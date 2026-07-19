import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const allowedTasks = new Set(["assembleDebug", "bundleRelease", "testDebugUnitTest"]);
const task = process.argv[2];
if (!allowedTasks.has(task)) {
  throw new Error(`Unsupported Android Gradle task: ${task || "missing"}`);
}

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const windows = process.platform === "win32";
const wrapper = windows ? "gradlew.bat" : "./gradlew";
const child = spawn(wrapper, ["--no-daemon", task], {
  cwd: resolve(root, "android"),
  shell: windows,
  stdio: "inherit"
});

child.once("error", error => {
  console.error(`Unable to start the Android Gradle wrapper: ${error.message}`);
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  if (signal) console.error(`Android Gradle was interrupted by ${signal}.`);
  process.exitCode = Number.isInteger(code) ? code : 1;
});
