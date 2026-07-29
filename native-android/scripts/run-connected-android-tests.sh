#!/usr/bin/env bash
set -u

cd "$(dirname "$0")/.."

mkdir -p build/emulator-artifacts
adb wait-for-device
adb shell settings put global window_animation_scale 0 || true
adb shell settings put global transition_animation_scale 0 || true
adb shell settings put global animator_duration_scale 0 || true
adb logcat -c || true

set +e
./gradlew :app:connectedLocalDebugAndroidTest --stacktrace
status=$?

adb logcat -d > build/emulator-artifacts/logcat.txt || true
adb shell getprop > build/emulator-artifacts/getprop.txt || true
adb shell dumpsys activity > build/emulator-artifacts/dumpsys-activity.txt || true
if [ "$status" -ne 0 ]; then
  adb exec-out screencap -p > build/emulator-artifacts/failure-screenshot.png || true
fi

exit "$status"
