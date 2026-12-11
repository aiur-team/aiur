"""Real relay filesystem-failure and diagnostic retention."""
import json
import os
import signal
import socket
import unittest

import agent_relay_test as harness


class RelayIOTest(unittest.TestCase):
    setUp = harness.RelayTest.setUp
    start = harness.RelayTest.start
    connect = harness.RelayTest.connect
    send = harness.RelayTest.send
    read = harness.RelayTest.read
    read_frame = harness.RelayTest.read_frame
    wait = harness.RelayTest.wait
    assert_group_dead = harness.RelayTest.assert_group_dead

    def tearDown(self):
        for client in self.clients:
            client.close()
        manifest = self.directory / 'relay.json'
        if manifest.exists():
            metadata = json.loads(manifest.read_text())
            for identifier, grouped in ((metadata['pgid'], True), (metadata['relay_pid'], False)):
                try:
                    (os.killpg if grouped else os.kill)(identifier, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        self.temp.cleanup()

    def assert_io_failure_stops(self, client, stream, metadata):
        client.settimeout(2)
        received = []
        try:
            while line := stream.readline():
                received.append(json.loads(line))
        except socket.timeout:
            self.fail('I/O failure left controller connected')
        self.assertTrue(any(frame.get('error') == 'io_failure' for frame in received), received)
        self.wait(lambda: not (self.directory / 'ctl.sock').exists(), timeout=3)
        self.assert_group_dead(metadata['pgid'])

    def test_full_journal_disconnects_controller_and_stops_provider(self):
        (self.directory / 'out.journal').symlink_to('/dev/full')
        self.start()
        client, stream, metadata = self.connect(1)
        self.send(client, op='stdin', line='cannot journal\n')
        self.assert_io_failure_stops(client, stream, metadata)

    def test_manifest_write_failure_disconnects_controller_and_stops_provider(self):
        self.start()
        client, stream, metadata = self.connect(1)
        (self.directory / 'relay.json.tmp').mkdir()
        self.send(client, op='stdin', line='cannot persist\n')
        self.assert_io_failure_stops(client, stream, metadata)

    def test_write_to_closed_provider_stdin_keeps_controller_for_exit_status(self):
        # Same pipe state as a provider that exited but is not reaped yet (#6212).
        self.start("import os, time\nos.close(0)\nprint('ready', flush=True)\ntime.sleep(30)")
        client, stream, _ = self.connect(1)
        self.assertEqual(self.read_frame(client, stream)['line'], 'ready')
        self.send(client, op='stdin', line='first\n')
        self.send(client, op='stdin', line='second\n')
        self.assertEqual(self.read(stream), {'op': 'error', 'error': 'provider_exited'})
        self.send(client, op='signal', name='TERM')
        replies = []
        while (reply := self.read(stream))['op'] != 'exit':
            replies.append(reply)
        self.assertEqual(reply['status'], 143)
        self.assertTrue(all(r == {'op': 'error', 'error': 'provider_exited'} for r in replies), replies)

    def test_stderr_is_delivered_and_journaled_once_without_duplicate_log(self):
        self.start("import os\nos.write(2, b'diagnostic\\nlatest\\n')")
        self.wait(lambda: json.loads((self.directory / 'relay.json').read_text())['exit_status'] == 0)
        client, stream, _ = self.connect(1)
        frames = [self.read_frame(client, stream), self.read_frame(client, stream)]
        self.assertEqual([frame['line'] for frame in frames], ['diagnostic', 'latest'])
        self.assertEqual(self.read(stream), {'op': 'exit', 'status': 0})
        self.assertEqual((self.directory / 'out.journal').read_bytes(), b'diagnostic\nlatest\n')
        self.assertFalse((self.directory / 'err.log').exists())


if __name__ == '__main__':
    unittest.main()
