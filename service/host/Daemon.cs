using System.Diagnostics;
using System.Text;
using State = NodeGSC.ServiceHost.Program.State;

namespace NodeGSC.ServiceHost;

internal static class Daemon
{
    private static ProcessStartInfo Launch(bool test)
    {
        var host = new DirectoryInfo(AppContext.BaseDirectory);
        if (!host.Name.Equals("host", StringComparison.OrdinalIgnoreCase) ||
            host.FullName.StartsWith(@"\\", StringComparison.Ordinal) || host.Parent == null)
            throw new IOException();
        string program = Path.Combine(host.Parent.FullName, "program");
        string node = Path.Combine(program, "node.exe");
        string script = Path.Combine(program, "service", "daemon.cjs");
        foreach (var file in new[] { node, script })
        {
            var info = new FileInfo(file);
            for (var dir = info.Directory; dir != null; dir = dir.Parent)
                if ((dir.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException();
            if (!info.Exists || info.Length == 0 || (info.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException();
        }
        if ((host.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException();
        var start = new ProcessStartInfo(node) {
            WorkingDirectory = program, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false)
        };
        start.ArgumentList.Add(script);
        start.ArgumentList.Add(test ? "--console-test" : "--service");

        // No inherited NODE_OPTIONS, NODE_PATH, loader overrides or secrets.
        var env = start.Environment;
        env.Clear();
        string sys = Environment.SystemDirectory;
        string win = Directory.GetParent(sys)!.FullName;
        env["SystemRoot"] = env["windir"] = win;
        env["SystemDrive"] = Path.GetPathRoot(win)!.TrimEnd('\\');
        env["ProgramData"] = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
        env["ComSpec"] = Path.Combine(sys, "cmd.exe");
        env["Path"] = string.Join(';', sys, win, Path.Combine(sys, "WindowsPowerShell", "v1.0"));
        env["TEMP"] = env["TMP"] = Path.GetTempPath();
        return start;
    }

    // Process only short, complete protocol lines. No stderr, daemon text,
    // unexpected line contents, paths or exceptions are forwarded to callers.
    internal static async Task ReadTokens(Stream stream, Action<string> token)
    {
        byte[] buffer = new byte[4096], line = new byte[32];
        int count = 0, size;
        while ((size = await stream.ReadAsync(buffer)) != 0)
        {
            for (int i = 0; i < size; i++)
            {
                if (buffer[i] == '\n')
                {
                    if (count <= line.Length)
                    {
                        if (count > 0 && line[count - 1] == '\r') count--;
                        token(Encoding.ASCII.GetString(line, 0, count));
                    }
                    count = 0;
                }
                else if (count < line.Length) line[count++] = buffer[i];
                else count = line.Length + 1;
            }
        }
    }

    private sealed class Protocol(bool test)
    {
        private int phase;
        internal readonly TaskCompletionSource Ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly TaskCompletionSource Invalid = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal bool Complete => Volatile.Read(ref phase) == 4 && !Invalid.Task.IsCompleted;
        private bool Advance(int prior)
        {
            if (Interlocked.CompareExchange(ref phase, prior + 1, prior) == prior) return true;
            Invalid.TrySetResult();
            return false;
        }
        internal void RequestStop() => Advance(1);
        internal void Accept(string token)
        {
            switch (token)
            {
                case "READY": if (Advance(0)) Ready.TrySetResult(); break;
                case "STOPPING": if (Advance(2) && test) Console.WriteLine("STOPPING"); break;
                case "STOPPED": Advance(3); break;
                case "ERROR": Invalid.TrySetResult(); break;
            }
        }
    }

    private static async Task<bool> Pending(Task work, State state, int seconds, Func<State,uint,bool> report)
    {
        var elapsed = Stopwatch.StartNew();
        uint checkpoint = 1;
        while (!work.IsCompleted)
        {
            int left = seconds * 1000 - (int)elapsed.ElapsedMilliseconds;
            if (left <= 0) return false;
            if (await Task.WhenAny(work, Task.Delay(Math.Min(5000, left))) == work) break;
            if (!report(state, ++checkpoint) && state == State.Starting) return false;
        }
        return true;
    }

    internal static async Task<int> Run(bool test, Task<string> control, Func<State,uint,bool> report)
    {
        if (!report(State.Starting, 1)) return 4;
        using var process = new Process();
        try
        {
            process.StartInfo = Launch(test);
            if (!process.Start()) return 10;
        }
        catch { return 10; }

        var wire = new Protocol(test);
        Task stdout = ReadTokens(process.StandardOutput.BaseStream, wire.Accept);
        _ = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
        Task exit = process.WaitForExitAsync();
        Task failure = Task.WhenAny(exit, stdout, wire.Invalid.Task);
        int code = 0;
        if (!await Pending(Task.WhenAny(wire.Ready.Task, failure), State.Starting, 120, report))
            code = 11;
        else if (!wire.Ready.Task.IsCompleted || failure.IsCompleted) code = 12;
        else if (!report(State.Running, 0)) code = 4;
        else
        {
            if (test) Console.WriteLine("READY");
            await Task.WhenAny(control, failure);
            if (failure.IsCompleted || process.HasExited) code = 13;
        }

        // A startup/protocol error still requests one orderly drain. If the
        // deadline expires, disposal closes our handles only. Never kill a game.
        if (!report(State.Stopping, 1) && code == 0) code = 4;
        if (!process.HasExited)
        {
            wire.RequestStop();
            try
            {
                string command = control.IsCompletedSuccessfully ? control.Result : "STOP";
                await process.StandardInput.WriteLineAsync(command).WaitAsync(TimeSpan.FromSeconds(2));
            }
            catch
            {
                if (code == 0) code = 14;
                try { process.StandardInput.Close(); } catch { }
            }
        }
        if (!await Pending(exit, State.Stopping, 270, report)) return 15;
        await exit;
        try { await stdout.WaitAsync(TimeSpan.FromSeconds(3)); }
        catch { if (code == 0) code = 16; }
        if (code != 0) return code;
        if (process.ExitCode != 0) return 17;
        return wire.Complete ? 0 : 16;
    }
}
