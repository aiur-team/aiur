# Qualify one Linux worker and its helper

A build finishes, but its helper keeps running. **May the next job have the slot?** Not until the host shows that the whole tree is gone.

This example runs one fixed, harmless build under real Linux limits and gives the readings to [`qualifyProfile`](host-profile.mts). It adds no package, service or public interface.

## Try the decisions offline

```bash
node --test components/agent-sandbox/test/linux-consumer.test.mts
```

Recorded files stand in for the kernel and a small fake for Docker. A simulation must bring every part itself, so it has no way to a real program. The result is always `simulated host`, never `qualified`.

## Run it on a disposable host

**Use a fresh GitHub-hosted Ubuntu 24.04 runner only.** Never run it on a personal machine or a machine that holds secrets.

```bash
node components/agent-sandbox/test/linux-consumer.mts --disposable-host
```

The command also needs `GITHUB_ACTIONS=true` and `RUNNER_ENVIRONMENT=github-hosted`, which the runner sets. A job that clears its environment must pass both. These values prevent a mistake. They do not prove that a host is disposable.

It needs Linux with cgroup v2, a local Docker daemon that enforces memory, swap, CPU and process limits, `tar`, Node 24, and a user and group other than root. Without the opt-in the command starts no program at all. It uses no `sudo`, installs nothing and downloads nothing.

| Exit code | Result | Meaning |
| --- | --- | --- |
| 0 | `qualified` | Every reading below was seen on this host in this run |
| 1 | `unqualified` | A reading was missing, late, conflicting or wrong |
| 2 | `unsupported` | No opt-in, or a required feature is absent or changed. No measured worker started |

## What must be seen

**First a control tree, then the measured one.** The control tree has the same settings and a 12 s deadline. All its readings must pass, and it must be gone, before the measured worker may start. `reason` names the control failure. A requested limit never counts as a reading.

A separate process reads the kernel for the worker and again for its helper.

| Control | Setting | Reading |
| --- | --- | --- |
| Memory | 256 MiB, no swap | Kernel cap, and a third process that the kernel ended at that cap |
| CPU | Half of one core | Kernel quota, and periods in which the kernel held the tree back |
| Processes | 64 | Kernel cap |
| Time | Ends 5 s before the requested deadline | The control tree was whole in every reading before its deadline, with the last one at most 750 ms earlier, and gone within 5 s after it |
| Files | Read only | No writable disk mount. The checkout, home and container socket are absent |
| Network | None | Own network namespace with only a loopback interface |
| Rights | The runner's own user, not root | No capabilities and no way to gain any |
| Environment | Clean | The synthetic host marker is absent |

Then three steps show who holds the slot.

1. **Parent loss** · A signal to the exact container tells the supervisor to end its own worker. No process number is ever signalled from the host. The helper still counts, so the slot stays reserved.
2. **Cancel** · Docker stops the container. A new reader checks the same boot and container identity. The container, its group and every recorded process must be gone.
3. **Release** · The slot is released once. A caller that asks again gets the first receipt.

If a reading is missing, the slot stays reserved. A file that cannot be read never counts as absent, and a reading from another boot counts for nothing.

**Removal** · The command removes only its own containers and image, by the full identity that Docker gave them. It also does so after a failure, and `removed` tells whether nothing is left.

**Time** · Everything shares one budget of 120 s. Work stops at 85 s and cancellation at 100 s, so removal always has time left. A program gets at most 15 s.

## How the tree ends on time

Docker has no time limit of its own. The first process in the container is therefore a small supervisor that exits at the deadline. The kernel then ends every other process in that container, so neither the caller nor Docker has to act. The control tree proves this on the host.

The worker runs as the same user as the supervisor. It could stop the supervisor early, which only ends the tree sooner. It could also pause the supervisor, so this design suits **trusted fixed work only**.

## What the container gets

The image holds Node, the libraries that Node has loaded, the worker and one input file. It has no shell and no package. No host path, socket, login or variable goes in.

## Limits

- A result covers one host, one boot and this fixed build. It says nothing about other hosts or real agent work.
- The worker shares the host's kernel. This is not a virtual machine.
- **Access to the Docker daemon equals root on that host.** The command has it, the worker does not. This is acceptable only because the host is thrown away.
- Readings are samples. An end within the last 750 ms before the deadline can stay unseen.
- The slot lives in memory. A lost caller or host needs the durable owner of the reservation.
- If the caller is killed, both trees still end at their deadline and Docker removes them. The local image stays until the host is thrown away.
- The output has counts and limits only. Error text for the operator goes to standard error and may contain paths of the runner.
