using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        using var backend = new LocalBackend();
        using var window = new LauncherWindow(backend, Array.IndexOf(args, "--browser") >= 0);
        Application.Run(window);
    }
}

internal sealed class LocalBackend : IDisposable
{
    private readonly DirectoryInfo temporary = Directory.CreateTempSubdirectory("antennalab-");
    private Process process;

    public async Task<Uri> StartAsync(CancellationToken cancellation)
    {
        string folder = AppContext.BaseDirectory;
        string python = Path.Combine(folder, "Python", "pythonw.exe");
        string script = Path.Combine(folder, "App", "desktop", "antennalab.py");
        if (!File.Exists(python) || !File.Exists(script))
        {
            throw new FileNotFoundException("Extract the entire AntennaLab ZIP before opening the app.");
        }

        string readyFile = Path.Combine(temporary.FullName, "ready.txt");
        var start = new ProcessStartInfo(python)
        {
            WorkingDirectory = folder,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        foreach (string argument in new[] { "-B", script, "--serve", "--ready-file", readyFile })
        {
            start.ArgumentList.Add(argument);
        }
        process = Process.Start(start) ?? throw new InvalidOperationException("The local calculation engine could not start.");

        var elapsed = Stopwatch.StartNew();
        while (elapsed.Elapsed < TimeSpan.FromSeconds(30))
        {
            cancellation.ThrowIfCancellationRequested();
            if (process.HasExited)
            {
                throw new InvalidOperationException($"The local calculation engine exited with code {process.ExitCode}.");
            }
            if (File.Exists(readyFile))
            {
                string value = (await File.ReadAllTextAsync(readyFile, cancellation)).Trim();
                if (value.Length != 0)
                {
                    if (Uri.TryCreate(value, UriKind.Absolute, out Uri address) && address.Scheme == Uri.UriSchemeHttp
                        && address.Host == "127.0.0.1" && !address.IsDefaultPort && address.UserInfo.Length == 0
                        && address.PathAndQuery == "/" && address.Fragment.Length == 0)
                    {
                        return address;
                    }
                    throw new InvalidOperationException("The calculation engine did not report a local address.");
                }
            }
            await Task.Delay(100, cancellation);
        }
        throw new TimeoutException("The local calculation engine took too long to start.");
    }

    public void Dispose()
    {
        try
        {
            if (process != null && !process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                process.WaitForExit(5000);
            }
        }
        catch (InvalidOperationException)
        {
            // The engine may finish between checking its state and stopping it.
        }
        finally
        {
            process?.Dispose();
            try { temporary.Delete(recursive: true); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}

internal sealed class LauncherWindow : Form
{
    private readonly LocalBackend backend;
    private readonly bool useBrowser;
    private readonly CancellationTokenSource closing = new();

    public LauncherWindow(LocalBackend backend, bool useBrowser)
    {
        this.backend = backend;
        this.useBrowser = useBrowser;
        Text = "AntennaLab";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1280, 880);
        MinimumSize = new Size(680, 500);
        ShowStatus("Starting AntennaLab…");
        Shown += StartApplication;
        FormClosing += (_, _) => closing.Cancel();
        FormClosed += (_, _) => closing.Dispose();
    }

    private async void StartApplication(object sender, EventArgs args)
    {
        try
        {
            CancellationToken cancellation = closing.Token;
            Uri address = await backend.StartAsync(cancellation);
            if (!useBrowser)
            {
                try
                {
                    await OpenWebViewAsync(address, cancellation);
                    return;
                }
                catch (Exception error) when (!cancellation.IsCancellationRequested)
                {
                    Trace.TraceWarning("AntennaLab WebView2 startup failed: {0}", error.GetType().Name);
                }
            }
            cancellation.ThrowIfCancellationRequested();
            OpenBrowser(address);
        }
        catch (OperationCanceledException) { }
        catch (Exception error)
        {
            if (!IsDisposed)
            {
                MessageBox.Show(this, error.Message, "AntennaLab could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }
    }

    private async Task OpenWebViewAsync(Uri address, CancellationToken cancellation)
    {
        string runtime = Path.Combine(AppContext.BaseDirectory, "App", "WebView2");
        if (!File.Exists(Path.Combine(runtime, "msedgewebview2.exe")))
        {
            throw new FileNotFoundException("The bundled WebView2 runtime is missing.");
        }
        string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AntennaLab", "WebView2");
        var environment = await CoreWebView2Environment.CreateAsync(runtime, profile).WaitAsync(TimeSpan.FromSeconds(20), cancellation);
        cancellation.ThrowIfCancellationRequested();

        ClearContent();
        var browser = new WebView2 { Dock = DockStyle.Fill };
        Controls.Add(browser);
        await browser.EnsureCoreWebView2Async(environment).WaitAsync(TimeSpan.FromSeconds(20), cancellation);
        cancellation.ThrowIfCancellationRequested();

        var webView = browser.CoreWebView2;
        webView.Settings.AreHostObjectsAllowed = false;
        webView.Settings.IsWebMessageEnabled = false;
        webView.Settings.AreDevToolsEnabled = false;
        webView.NavigationStarting += (_, args) =>
        {
            if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out Uri target) || !IsSameOrigin(address, target))
            {
                args.Cancel = true;
                if (args.IsUserInitiated) OpenExternal(target);
            }
        };
        webView.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            if (args.IsUserInitiated && Uri.TryCreate(args.Uri, UriKind.Absolute, out Uri target))
            {
                OpenExternal(target);
            }
        };

        var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        void CheckNavigation(object sender, CoreWebView2NavigationCompletedEventArgs args) => loaded.TrySetResult(args.IsSuccess);
        webView.NavigationCompleted += CheckNavigation;
        try
        {
            browser.Source = address;
            if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(20), cancellation))
            {
                throw new InvalidOperationException("WebView2 could not load the local page.");
            }
        }
        finally
        {
            webView.NavigationCompleted -= CheckNavigation;
        }
    }

    private static bool IsSameOrigin(Uri left, Uri right) =>
        left.Scheme == right.Scheme && left.Host == right.Host && left.Port == right.Port && right.UserInfo.Length == 0;

    private void OpenExternal(Uri target)
    {
        if (target?.Scheme != Uri.UriSchemeHttps) return;
        try { Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true })?.Dispose(); }
        catch (System.ComponentModel.Win32Exception)
        {
            MessageBox.Show(this, "The link could not be opened in your browser.", Text);
        }
    }

    private void OpenBrowser(Uri address)
    {
        Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true })?.Dispose();
        MinimumSize = new Size(420, 180);
        ClientSize = new Size(440, 150);
        CenterToScreen();
        ShowStatus("AntennaLab is running offline in your browser.\nClose this window when you are finished.");
    }

    private void ShowStatus(string message)
    {
        ClearContent();
        Controls.Add(new Label { Dock = DockStyle.Fill, Text = message, TextAlign = ContentAlignment.MiddleCenter });
    }

    private void ClearContent()
    {
        while (Controls.Count != 0) Controls[0].Dispose();
    }
}
