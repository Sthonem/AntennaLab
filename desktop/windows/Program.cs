using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static int Main()
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string python = Path.Combine(folder, "Python", "pythonw.exe");
        string script = Path.Combine(folder, "App", "desktop", "antennalab.py");

        try
        {
            if (!File.Exists(python) || !File.Exists(script))
            {
                throw new FileNotFoundException("Extract the entire AntennaLab folder before opening the application.");
            }

            var start = new ProcessStartInfo(python, "-B \"" + script + "\"")
            {
                WorkingDirectory = folder,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using (Process app = Process.Start(start))
            {
                if (app == null)
                {
                    throw new InvalidOperationException("The AntennaLab process could not be started.");
                }
                app.WaitForExit();
                return app.ExitCode;
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "AntennaLab could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
