using System.Runtime.InteropServices;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]

namespace NodeGSC.ServiceHost;

internal static class Program
{
    private const string Name = "NodeGSC";
    private static readonly TaskCompletionSource<string> Request = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private static readonly MainCallback ServiceEntry = ServiceMain;
    private static readonly ControlCallback Handler = Control;
    private static nint handle;
    private static int result = 1;

    private static int Main(string[] args)
    {
        try
        {
            if (args is ["--console-test"])
            {
                _ = Task.Run(ReadConsole);
                var code = Daemon.Run(true, Request.Task, (_, _) => true).GetAwaiter().GetResult();
                Console.WriteLine(code == 0 ? "STOPPED" : "ERROR");
                return code;
            }
            if (args.Length != 0) return 2;
            var table = new Entry[] {
                new() { Name = Name, Procedure = Marshal.GetFunctionPointerForDelegate(ServiceEntry) },
                default
            };
            if (!StartServiceCtrlDispatcherW(table)) return 3;
            return result;
        }
        catch
        {
            try { Console.Error.WriteLine("Service host unavailable."); } catch { }
            return 1;
        }
    }

    private static async Task ReadConsole()
    {
        try
        {
            await Daemon.ReadTokens(Console.OpenStandardInput(), token =>
            {
                if (token == "STOP") Request.TrySetResult("STOP");
                if (token is "SHUTDOWN" or "PRESHUTDOWN") Request.TrySetResult("PRESHUTDOWN");
            });
        }
        catch { }
        finally { Request.TrySetResult("STOP"); }
    }

    // The SCM dispatcher thread must return promptly. The service main thread
    // owns all child I/O, wait hints, checkpoints and the single final report.
    private static uint Control(uint code, uint eventType, nint eventData, nint context)
    {
        switch (code)
        {
            case 1: Request.TrySetResult("STOP"); return 0;
            case 5: case 15: Request.TrySetResult("PRESHUTDOWN"); return 0;
            case 4: return 0; // INTERROGATE
            default: return 120; // ERROR_CALL_NOT_IMPLEMENTED
        }
    }

    private static void ServiceMain(uint argc, nint argv)
    {
        try
        {
            handle = RegisterServiceCtrlHandlerExW(Name, Handler, 0);
            if (handle == 0) return;
            result = Daemon.Run(false, Request.Task, Report).GetAwaiter().GetResult();
        }
        catch { result = 1; }
        // Do not touch the service handle again after SERVICE_STOPPED.
        if (handle != 0 && !Report(State.Stopped, 0)) result = 4;
    }

    internal enum State : uint { Stopped = 1, Starting = 2, Stopping = 3, Running = 4 }

    private static bool Report(State state, uint checkpoint)
    {
        bool failed = state == State.Stopped && result != 0;
        var status = new ServiceStatus {
            Type = 0x10, Current = state,
            Accepted = state == State.Running ? 0x105u : 0, // STOP | SHUTDOWN | PRESHUTDOWN
            Error = failed ? 1066u : 0, Specific = failed ? (uint)result : 0,
            Checkpoint = checkpoint, Hint = checkpoint == 0 ? 0u : 15000u
        };
        return SetServiceStatus(handle, ref status);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Entry { internal string? Name; internal nint Procedure; }

    [StructLayout(LayoutKind.Sequential)]
    private struct ServiceStatus
    {
        internal uint Type;
        internal State Current;
        internal uint Accepted, Error, Specific, Checkpoint, Hint;
    }

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate void MainCallback(uint argc, nint argv);
    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate uint ControlCallback(uint code, uint eventType, nint eventData, nint context);

    [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool StartServiceCtrlDispatcherW([In] Entry[] table);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern nint RegisterServiceCtrlHandlerExW(string name, ControlCallback handler, nint context);
    [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool SetServiceStatus(nint service, ref ServiceStatus status);
}
