import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

if (process.platform !== "win32") {
  console.error("build-win-exe.mjs must be run on Windows.");
  process.exit(1);
}

const root = process.cwd();
const buildDir = resolve(root, "build", "win-exe");
const releaseDir = resolve(root, "build", "releases");
const stageDir = join(buildDir, "stage");
const appDir = join(stageDir, "app");
const launcherDir = join(buildDir, "launcher");
const launcherSource = join(launcherDir, "ManualLmLauncher.cs");
const launcherStub = join(launcherDir, "manualLM-launcher-stub.exe");
const payloadArchive = join(buildDir, "manualLM-payload.tar.gz");
const exePath = join(releaseDir, "manualLM-win-x64.exe");
const launcherScript = join(appDir, "launch.cmd");
const cscPath = resolve(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
const npmCommand = process.execPath;
const npmArgs =
  process.platform === "win32"
    ? [resolve(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")]
    : [];
const payloadMarker = "MANUALLM_PAYLOAD_TGZ1";

rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });
mkdirSync(stageDir, { recursive: true });
mkdirSync(appDir, { recursive: true });
mkdirSync(launcherDir, { recursive: true });
mkdirSync(releaseDir, { recursive: true });

if (!existsSync(cscPath)) {
  console.error(`Missing C# compiler at ${cscPath}`);
  process.exit(1);
}

copyRecursive(resolve(root, "dist"), join(appDir, "dist"));
copyFileSync(resolve(root, "package.json"), join(appDir, "package.json"));
copyFileSync(resolve(root, "package-lock.json"), join(appDir, "package-lock.json"));
copyFileSync(process.execPath, join(appDir, "node.exe"));

writeFileSync(
  launcherScript,
  [
    "@echo off",
    "setlocal",
    'cd /d "%~dp0"',
    "node.exe dist\\bootstrap.js %*",
    "exit /b %ERRORLEVEL%",
    "",
  ].join("\r\n"),
);

run(npmCommand, [...npmArgs, "ci", "--omit=dev", "--ignore-scripts"], { cwd: appDir });

run("tar", ["-czf", payloadArchive, "-C", appDir, "."]);

writeFileSync(launcherSource, launcherSourceText());
run(cscPath, [
  "/nologo",
  "/target:exe",
  "/optimize+",
  "/platform:x64",
  `/out:${launcherStub}`,
  launcherSource,
]);

copyFileSync(launcherStub, exePath);
appendFileSync(exePath, readFileSync(payloadArchive));
appendFileSync(exePath, payloadFooter(payloadArchive));

console.log(`Built ${exePath}`);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    stdio: "inherit",
    shell: false,
  });

  if (result.error) {
    console.error(`Failed to run ${command}:`, result.error);
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(`Command failed: ${command} ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
}

function copyRecursive(from, to) {
  run("powershell", [
    "-NoProfile",
    "-Command",
    `Copy-Item -Path '${escapePowerShellPath(from)}' -Destination '${escapePowerShellPath(to)}' -Recurse -Force`,
  ]);
}

function payloadFooter(zipPath) {
  const payload = readFileSync(zipPath);
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(payload.length));
  return Buffer.concat([size, Buffer.from(payloadMarker, "utf8")]);
}

function escapePowerShellPath(value) {
  return value.replace(/'/g, "''");
}

function launcherSourceText() {
  return `
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;

internal static class Program
{
    private const string Marker = "${payloadMarker}";

    private static int Main(string[] args)
    {
        try
        {
            var exePath = Assembly.GetExecutingAssembly().Location;
            var payloadPath = EnsurePayloadExtracted(exePath);
            var startInfo = new ProcessStartInfo
            {
                FileName = Path.Combine(payloadPath, "node.exe"),
                Arguments = QuoteArgument(Path.Combine(payloadPath, "dist", "bootstrap.js")) + BuildArgumentList(args),
                WorkingDirectory = payloadPath,
                UseShellExecute = false,
            };

            using (var process = Process.Start(startInfo))
            {
                if (process == null)
                {
                    Console.Error.WriteLine("Failed to start bundled Node runtime.");
                    return 1;
                }

                process.WaitForExit();
                return process.ExitCode;
            }
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex);
            return 1;
        }
    }

    private static string EnsurePayloadExtracted(string exePath)
    {
        var exeInfo = new FileInfo(exePath);
        var versionId = exeInfo.Length.ToString("x") + "-" + exeInfo.LastWriteTimeUtc.Ticks.ToString("x");
        var baseDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "manualLM",
            "embedded",
            versionId);
        var markerPath = Path.Combine(baseDir, ".ready");
        var appDir = Path.Combine(baseDir, "app");

        if (File.Exists(markerPath) && File.Exists(Path.Combine(appDir, "node.exe")))
        {
            return appDir;
        }

        Directory.CreateDirectory(baseDir);
        var archivePath = Path.Combine(baseDir, "payload.tar.gz");
        ExtractPayload(exePath, archivePath);

        if (Directory.Exists(appDir))
        {
            Directory.Delete(appDir, true);
        }

        Directory.CreateDirectory(appDir);
        ExtractArchive(archivePath, appDir);
        File.WriteAllText(markerPath, versionId);
        return appDir;
    }

    private static void ExtractPayload(string exePath, string archivePath)
    {
        var markerBytes = System.Text.Encoding.UTF8.GetBytes(Marker);

        using (var source = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (source.Length < markerBytes.Length + 8)
            {
                throw new InvalidOperationException("Embedded payload footer is missing.");
            }

            source.Seek(-markerBytes.Length, SeekOrigin.End);
            var actualMarker = new byte[markerBytes.Length];
            ReadExactly(source, actualMarker, 0, actualMarker.Length);

            if (!actualMarker.SequenceEqual(markerBytes))
            {
                throw new InvalidOperationException("Embedded payload marker mismatch.");
            }

            source.Seek(-(markerBytes.Length + 8), SeekOrigin.End);
            var sizeBytes = new byte[8];
            ReadExactly(source, sizeBytes, 0, sizeBytes.Length);
            var payloadSize = BitConverter.ToInt64(sizeBytes, 0);

            if (payloadSize <= 0 || payloadSize > source.Length)
            {
                throw new InvalidOperationException("Embedded payload size is invalid.");
            }

            var payloadOffset = source.Length - markerBytes.Length - 8 - payloadSize;
            source.Seek(payloadOffset, SeekOrigin.Begin);

            using (var output = new FileStream(archivePath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                source.CopyTo(output);
                output.SetLength(payloadSize);
            }
        }
    }

    private static void ExtractArchive(string archivePath, string destination)
    {
        var tarPath = Path.Combine(Environment.SystemDirectory, "tar.exe");
        if (!File.Exists(tarPath))
        {
            throw new InvalidOperationException("tar.exe is required to extract the embedded payload.");
        }

        var startInfo = new ProcessStartInfo
        {
            FileName = tarPath,
            Arguments = "-xzf " + QuoteArgument(archivePath) + " -C " + QuoteArgument(destination),
            UseShellExecute = false,
        };

        using (var process = Process.Start(startInfo))
        {
            if (process == null)
            {
                throw new InvalidOperationException("Failed to start tar.exe.");
            }

            process.WaitForExit();
            if (process.ExitCode != 0)
            {
                throw new InvalidOperationException("tar.exe failed to extract the embedded payload.");
            }
        }
    }

    private static string BuildArgumentList(string[] args)
    {
        if (args == null || args.Length == 0)
        {
            return string.Empty;
        }

        return " " + string.Join(" ", args.Select(QuoteArgument));
    }

    private static string QuoteArgument(string value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return "\\\"\\\"";
        }

        if (value.IndexOfAny(new[] { ' ', '\t', '\"' }) < 0)
        {
            return value;
        }

        return "\\\"" + value.Replace("\\\\", "\\\\\\\\").Replace("\\\"", "\\\\\\\"") + "\\\"";
    }

    private static void ReadExactly(Stream stream, byte[] buffer, int offset, int count)
    {
        while (count > 0)
        {
            var read = stream.Read(buffer, offset, count);
            if (read == 0)
            {
                throw new EndOfStreamException();
            }

            offset += read;
            count -= read;
        }
    }
}
`.trimStart();
}
