#!/usr/bin/env python3
"""Smoke only the isolated staging app on a fresh Android emulator; no real phone or accounts."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "app.companiondesk.assistant.staging"
ACTIVITY = PACKAGE + "/app.companiondesk.assistant.MainActivity"

def run(*cmd, timeout=60):
    return subprocess.run(cmd, check=True, text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, timeout=timeout).stdout

devices = [line.split()[0] for line in run("adb", "devices").splitlines()[1:]
           if len(line.split()) == 2 and line.split()[1] == "device"]
if len(devices) != 1 or not devices[0].startswith("emulator-"):
    raise SystemExit("Refusing to run: exactly one disposable emulator is required")
serial = devices[0]

def adb(*args, timeout=60):
    return run("adb", "-s", serial, *args, timeout=timeout)

def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/companiondesk-smoke.xml")
    return list(ET.fromstring(adb("shell", "cat", "/sdcard/companiondesk-smoke.xml")).iter("node"))

def wait_text(label, timeout=80):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            for node in nodes():
                if label in (node.get("text", ""), node.get("content-desc", "")):
                    return node
        except (subprocess.SubprocessError, ET.ParseError):
            pass
        time.sleep(1)
    raise AssertionError("Missing expected visible control: " + label)

def tap(label):
    node = wait_text(label)
    bounds = [int(n) for n in re.findall(r"\d+", node.attrib["bounds"])]
    x1, y1, x2, y2 = bounds
    assert x1 < x2 and y1 < y2, label
    adb("shell", "input", "tap", str((x1+x2)//2), str((y1+y2)//2))

adb("install", sys.argv[1], timeout=180)
adb("shell", "svc", "wifi", "disable")
adb("shell", "svc", "data", "disable")
adb("shell", "am", "start", "-W", "-n", ACTIVITY)
wait_text("Skip the rest")
tap("Skip the rest")
tap("Really skip the rest?")
wait_text("Your question")
print("PASS fresh offline staging app onboarding and ask screen")
adb("shell", "am", "force-stop", PACKAGE)
adb("shell", "am", "start", "-W", "-n", ACTIVITY)
wait_text("Your question")
assert adb("shell", "pidof", PACKAGE).strip()
print("PASS relaunch retains completed setup with network disabled")
