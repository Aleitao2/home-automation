# UZ-1T Zigbee Sensor with OLED Display

![status](https://img.shields.io/badge/status-working-brightgreen) ![Zigbee](https://img.shields.io/badge/Zigbee-3.0-EB0443) ![TLSR8258](https://img.shields.io/badge/Telink-TLSR8258-blue) ![Home Assistant](https://img.shields.io/badge/Home%20Assistant-ZHA-41BDF5)

A cheap **Tuya UZ-1T** (TS0201) temperature and humidity sensor with custom firmware and an added
**SSD1306 128×64 OLED**. The stock sensor has no display. This one shows the temperature, humidity and
network status on the device, and still reports to Home Assistant over Zigbee.

The firmware is [**pvvx/ZigbeeTLc**](https://github.com/pvvx/ZigbeeTLc) plus a new board target and an OLED driver.

## What's in this folder

| Path | What it is |
|---|---|
| [`src/lcd_ssd1306.c`](src/lcd_ssd1306.c) | OLED driver: framebuffer, 5×7 font scaled ×2 and ×3, screen layout, hot-plug |
| [`src/board_uz1t.h`](src/board_uz1t.h) | Board definition: pins, sensor, battery and display options |
| [`src/register_uz1t.patch`](src/register_uz1t.patch) | Adds the board to the ZigbeeTLc build and sets the firmware version |
| [`zhaquirks/zigbeetlc.py`](zhaquirks/zigbeetlc.py) | ZHA quirk, with this device listed among the models that have a display |
| [`firmware/`](firmware) | Ready-made images, v0.1.4.2: `UZ1T.bin` for a wired programmer and `.zigbee` for OTA |

## Features
- Temperature, humidity and `CONNECTED` / `NO NETWORK` status on the OLED, laid out for dual-colour panels
  with a 16 px yellow strip at the top
- Display on/off from Home Assistant, which really puts the panel to sleep
- **Hot-plug:** the display can be unplugged and plugged back in, and it comes back on the next update
- Temperature and humidity offsets, measurement interval and °C/°F, all set from Home Assistant
- Zigbee OTA updates

## Hardware

| Part | Details |
|---|---|
| Sensor | Tuya UZ-1T, Zigbee model `TS0201`, manufacturer `_TZ3000_dnpd6ayp`, powered by 2× AAA |
| Board | `302010046-V2.0` |
| Chip | Telink TLSR8258 |
| Temperature / humidity | SHT30 |
| Display | SSD1306 128×64 I²C OLED at address `0x3C` |

### Wiring
The OLED shares the I²C bus of the temperature sensor, so it needs no extra GPIOs.

<img src="images/uz1t-board.jpg" width="640" alt="UZ-1T circuit board with wires soldered to the SDA, SCL and 3 V pads">

*Green and blue: the I²C pads. The red wire on the left: the 3 V supply.*

| OLED | UZ-1T |
|---|---|
| SCL | `PC3` |
| SDA | `PD2` |
| VCC | `3V0` |
| GND | GND |

**The SCL and SDA markings on the PCB are swapped.** Follow the chip pins, not the silkscreen.

Other pins: LED `PC2` (active low), button `PB4`, programming (SWS) `PA7`. The pinout comes from
[ZigbeeTLc issue #288](https://github.com/pvvx/ZigbeeTLc/issues/288), which also has photos of the board.

## Flashing

> Use these images only on this exact board. A wrong image can brick the device.

**First time, wired:** use a Telink SWS flasher such as
[TLSR825xComFlasher](https://github.com/pvvx/TlsrComSwireWriter).
1. Read the whole flash and keep it as a backup.
2. Write `UZ1T.bin` at address 0 (`wf 0`).

Never use the full erase command (`ea`). It also wipes the MAC address and the radio calibration.

**Updates, over Zigbee:** use the `.zigbee` file with a local ZHA OTA provider (see below). ZHA only offers it if
its version is higher than the installed one.

## Home Assistant (ZHA)
1. Copy `zhaquirks/zigbeetlc.py` to `/config/custom_zha_quirks/`.
2. Add this to `configuration.yaml` and restart Home Assistant:
   ```yaml
   zha:
     custom_quirks_path: /config/custom_zha_quirks
   ```
3. Pair the sensor. It joins as `Wing` / `TS0201-z`.

The quirk adds the display switch, the offsets, the measurement interval and the °C/°F setting.

For OTA updates from a local folder, add this too and put the `.zigbee` file in `/config/zigpy_ota/`:
```yaml
zha:
  custom_quirks_path: /config/custom_zha_quirks
  zigpy_config:
    ota:
      enabled: true
      extra_providers:
        - type: advanced
          warning: "I understand I can *destroy* my devices by enabling OTA updates from files. Some OTA updates can be mistakenly applied to the wrong device, breaking it. I am consciously using this at my own risk."
          path: /config/zigpy_ota
```
This provider doesn't check that a file suits the device, so keep only the image you need in that folder.

## Building from source
On Linux or WSL, with `git`, `make`, `unzip`, `bzip2` and Python 3. The Telink SDK and compiler come with ZigbeeTLc.

```bash
git clone https://github.com/Aleitao2/home-automation
git clone https://github.com/pvvx/ZigbeeTLc
cd ZigbeeTLc
git checkout 66e4b2f

UZ1T=../home-automation/zigbee/uz1t-oled-sensor/src
cp $UZ1T/board_uz1t.h $UZ1T/lcd_ssd1306.c src/
git apply $UZ1T/register_uz1t.patch

make install PYTHON=python3
make -j PYTHON=python3 PROJECT_NAME=UZ1T POJECT_DEF="-DBOARD=BOARD_UZ1T" ZNAME="Wing:TS0201-z"
```
`POJECT_DEF` is spelled that way in the ZigbeeTLc makefile. Both images end up in `bin/`.

## Customising
Everything is in `src/lcd_ssd1306.c` unless noted.

| To change | Edit |
|---|---|
| Screen layout | The page numbers in `update_lcd()`, `show_big_number_x10()` and `show_small_number()`. A page is 8 px tall |
| Text size | The last argument of `draw_str_center()`: 1, 2 or 3 |
| Status text | The strings in `update_lcd()`, up to 10 characters at size 2 |
| Rotate the image 180° | `0xA1` → `0xA0` and `0xC8` → `0xC0` in `ssd1306_config_cmd[]` |
| Contrast | The byte after `0x81` in `ssd1306_config_cmd[]` |
| I²C address | `SSD1306_I2C_ADDR`, `0x3D` on some modules |
| LED lit all the time | Swap `LED_ON` and `LED_OFF` in `board_uz1t.h` |
| Firmware version | `APP_BUILD` in ZigbeeTLc's `src/version_cfg.h`. Raise it for every OTA update |

Don't change the `BOARD_UZ1T` number: it's part of the OTA image type, so updates would stop matching the device.

## Credits
Based on [pvvx/ZigbeeTLc](https://github.com/pvvx/ZigbeeTLc), which also provides the ZHA quirk
(see [`LICENSE-ZigbeeTLc`](LICENSE-ZigbeeTLc)). Thanks to the contributors of
[issue #288](https://github.com/pvvx/ZigbeeTLc/issues/288) for the UZ-1T pinout.
