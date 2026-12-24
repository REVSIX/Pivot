# PlatformIO and serial devices

Pivot builds and uploads firmware with [PlatformIO](https://platformio.org/), and plots numbers your board prints over USB.

New in Pivot 0.5.0. You need [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html). Pivot finds it in PlatformIO's usual folder or on your `PATH`.

> [!CAUTION]
> New firmware can move motors as soon as it starts. Before uploading, secure the robot, keep clear of it, and have a way to cut power.

## Build and upload

1. Open the folder that contains `platformio.ini`.
2. Click **PlatformIO** in the toolbar.
3. Choose the environment, which is the board configuration from `platformio.ini`.
4. Click **Build** to compile.
5. Connect the board, choose its serial port, and click **Upload…**. Pivot shows what it will flash, and where, and asks you to confirm.

If you plug a board in after opening the dialog, click **Refresh devices**. Boards that upload through a USB bootloader or debug probe, such as ST-Link or Teensy, are found by PlatformIO and don't need a port.

Pivot closes the serial monitor before an upload, because only one program can use the port. When the upload succeeds, it offers to open the monitor again.

## Plot live readings

1. Click **PlatformIO**, then **Open serial monitor**.
2. Pivot switches to **Debug → Serial** and shows a card for each number it recognizes.

![Four live signals from a device in the Serial tab](../media/serial.png)

*These readings come from a simulated device.*

Point at a plot to compare all signals at that moment. **Hold view** freezes the display while recording continues. To see raw text or type to the board, open **PlatformIO → Terminal output**. Click **Disconnect monitor** to release the port.

You don't need a PlatformIO project to use the monitor. In any folder, pick a detected port and set the baud rate if it isn't 9600.

## Print something Pivot can read

Print a label, a colon or equals sign, and a number. A unit is optional. End each line with a newline.

```cpp
Serial.print("Battery Voltage: ");
Serial.print(volts, 3);
Serial.println(" V");
```

All of these work:

```text
Battery Voltage: 12.10 V
rpm=1200, current=2.4 A
Cell 8 3.920V  Cell 9 3.910V
{"signals":{"rpm":1200,"battery":{"value":12.1,"unit":"V"}}}
```

Separate several readings on one line with commas, tabs, or `|`. Anything Pivot can't read as a number still appears in the terminal output.

Readings are timed by when they reach your computer, not when the board measured them. USB adds a small, uneven delay, so use timestamps from the board itself for precise timing work.

## What this doesn't do

There's no breakpoint debugger, CAN capture, or hardware-in-the-loop testing. Pivot reads and sends serial text, and doesn't provide a safety layer or an emergency stop. [What HIL means](../concepts/simulation-and-testing.md)
