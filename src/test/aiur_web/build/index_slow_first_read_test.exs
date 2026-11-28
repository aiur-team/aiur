defmodule AiurWeb.Build.IndexSlowFirstReadTest do
  use ExUnit.Case, async: false
  import Aiur.TestSupport, only: [receive_barrier: 1]
  import Aiur.TestSupport.BuildHome.IndexParts
  alias AiurWeb.Build.Index

  # #8247: under load no first read finished inside the cap, and the hung part was never reread.
  test "a part that hangs on its first read is retried with backoff and later fills the timeline" do
    parent = self()

    pid =
      start_supervised!(
        {Index,
         name: nil,
         subscribe: fn -> :ok end,
         broadcast: fn _changes -> :ok end,
         read: fn dirty, _previous, _opts ->
           send(parent, {:read_started, self(), dirty})

           receive do
             :hang ->
               Process.put(:aiur_build_index_read_part, :history)
               send(parent, :hung)
               receive(do: (:never -> nil))

             {:return, parts} ->
               parts
           end
         end,
         timer: fn pid, message, ms ->
           send(parent, {:timer, pid, message, ms})
           make_ref()
         end,
         daemon_timer: fn _pid, _message, _ms -> make_ref() end,
         daemon_read: fn _opts -> %{state: "live", heartbeat_at: 1, observed_at: 2} end,
         clock: &now/0}
      )

    receive_barrier({:read_started, first, :all})
    send(first, :hang)
    receive_barrier(:hung)

    ExUnit.CaptureLog.capture_log(fn ->
      send(pid, {:read_timeout, :sys.get_state(pid).task.ref})
      # One step for the hung part, one for the still-unassembled settings.
      assert_receive {:timer, ^pid, :flush, 1_000}, 1_000
    end)

    assert MapSet.member?(:sys.get_state(pid).dirty, :history)

    send(pid, :flush)
    receive_barrier({:read_started, second, dirty})
    assert MapSet.member?(dirty, :history)
    ref = Process.monitor(second)
    send(second, {:return, parts([row(7)])})
    receive_barrier({:DOWN, ^ref, :process, ^second, _})
    :sys.get_state(pid)

    assert {:ok, snapshot} = Index.window(pid, "Etc/UTC")
    assert Enum.map(snapshot.sections.hist, & &1.id) == ["7"]
  end
end
