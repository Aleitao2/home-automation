# IR Blaster with Colour Screen (AVATTO S09)

![status](https://img.shields.io/badge/status-working-brightgreen) ![ESPHome](https://img.shields.io/badge/ESPHome-firmware-000000) ![BK7231T](https://img.shields.io/badge/BK7231T-LibreTiny-blue) ![Home Assistant](https://img.shields.io/badge/Home%20Assistant-integrated-41BDF5)

A Tuya **AVATTO S09** (Wi-Fi IR remote with temperature, humidity and an LCD clock) running **ESPHome** instead of the
Tuya firmware, so it works locally with Home Assistant. The original Wi-Fi module stays; I added a 1.54" colour screen.

It sends and learns IR codes, and it also **listens to the remotes in the room**: a button on any NEC remote
can control something else in Home Assistant.

| Before | After |
|---|---|
| <img src="images/before.jpg" width="360" alt="Original AVATTO S09 with its LCD clock"> | <img src="images/after.jpg" width="360" alt="The IR blaster with the colour screen"> |
| Original S09, with its LCD | With the 1.54" colour screen |

All the screens:

![Every screen of the IR blaster](images/screens.png)

*Rendered preview, not a photo. The screen text is in Portuguese.*

## Features

- **Send IR** from Home Assistant: NEC, Pronto or raw timings
- **Learn IR:** a 30 s window opened from Home Assistant or with the S09's button. Decodes NEC, Samsung, Sony, LG and RC5,
  and sends the full Pronto code for anything else
- **Remote buttons as triggers:** every NEC button heard fires an event, with a repeat count while it's held.
  The blaster ignores its own transmissions
- **Colour screen:** weather, date, clock, room temperature and humidity, plus feedback when learning and sending
- **Original functions kept:** temperature and humidity sensors, the button, the status LED, and the LCD clock, which is now set by Home Assistant
- Encrypted API and OTA updates

## What's in this repo

| Path | What it is |
|---|---|
| [`esphome/quarto-ir-blaster.yaml`](../esphome/quarto-ir-blaster.yaml) | The firmware |
| [`esphome/components/st7789_bitbang/`](../esphome/components/st7789_bitbang) | ESPHome display component for the ST7789, for chips where ESPHome has no `spi:` |

## Hardware

| Part | Used here |
|---|---|
| IR blaster | AVATTO S09, 5 V over USB |
| Wi-Fi module | WB3S (BK7231T, 2 MB flash), already in the S09. Some units have a CB3S (BK7231N) instead |
| Screen | 1.54" ST7789 IPS, 240×240, 7-pin (GND VCC SCL SDA RES DC BLK) |

Inside the S09, a second microcontroller (the "TuyaMCU") drives the LCD and reads the temperature/humidity sensor. It talks to the
Wi-Fi module over UART, and ESPHome's `tuya:` component handles that.

### WB3S pins

| Pin | Pad | Function |
|---|---|---|
| P6 | 7 | Button. The TuyaMCU shares this line, so use it only as an input |
| P8 | 14 | IR receiver |
| P9 | 13 | Status LED |
| P10 / RX1 | 15 | From the TuyaMCU, 9600 baud |
| P11 / TX1 | 16 | To the TuyaMCU |
| P26 | 5 | IR LED driver |

I traced these on my unit. Other S09 boards can differ, so check yours before flashing.

### Screen wiring

| Screen | WB3S pin | Pad |
|---|---|---|
| SCL | P14 | 4 |
| SDA | P24 | 6 |
| DC | P23 | 2 |
| RES | P1 | 12 |
| BLK | P7 (PWM dimming) | 10 |
| GND | GND | 9 |
| VCC | 3V3, or the S09's 5 V if the screen module has its own 3.3 V regulator | 8 (3V3) |

### The display component
ESPHome has no `spi:` on LibreTiny chips, so its SPI display drivers don't work on the WB3S. `st7789_bitbang` sends the pixels in software:
- 8-bit colour buffer (57.6 KB), so it fits in the BK7231T's RAM
- Only the rows that changed are sent
- At most about 15 ms per loop, so Wi-Fi, IR and the TuyaMCU keep running

## Flashing

I flashed the module over UART, removed from the board, because the TuyaMCU shares the same serial pins.
Later updates go over Wi-Fi (OTA).

1. Unsolder the WB3S and connect it to a USB-serial adapter set to **3.3 V logic**:

   | WB3S | Connect to |
   |---|---|
   | 3V3 (pad 8) | 3.3 V supply, 500 mA or more. The adapter's own 3.3 V pin may be too weak |
   | GND (pad 9) | Supply GND and adapter GND |
   | RX1 (pad 15) | Adapter TX |
   | TX1 (pad 16) | Adapter RX |
   | CEN (pad 1) | Touch to GND to reset, when `ltchiptool` is waiting for the chip |

2. Back up the original firmware with [ltchiptool](https://github.com/libretiny-eu/ltchiptool). Read it twice and compare the files:
   ```
   ltchiptool flash read -d COM6 bk7231t s09_original.bin
   ```
   **Never publish this file.** It contains your Wi-Fi password and the device's Tuya keys.
3. Copy `quarto-ir-blaster.yaml` and `components/` to your ESPHome config folder, and add the values from
   [`secrets.example.yaml`](../esphome/secrets.example.yaml) to your `secrets.yaml`.
   Set `weather_entity` at the top of the YAML to your own weather entity.
4. Compile it, then write the `.uf2` file:
   ```
   ltchiptool flash write -d COM6 firmware.uf2
   ```
5. Solder the module back, and add the device in Home Assistant.

## Using it in Home Assistant

### Sending
```yaml
# Address and command as decimal numbers: 0xC43B = 50235, 0xFF00 = 65280
action: esphome.quarto_ir_blaster_send_nec
data:
  address: 50235
  command: 65280
```
`esphome.quarto_ir_blaster_send_pronto` takes a Pronto `code`, and `esphome.quarto_ir_blaster_send_raw` takes a list of
timings in µs (`code`) and the carrier frequency (`carrier_hz`).

### Learning
Turn on the **IR learn mode** switch, or press the S09's button briefly, then press a button on the remote. The *Last IR code* sensor shows
the result, and Home Assistant gets the event `esphome.quarto_ir_learned` with `protocol`, `decoded` and the Pronto `code`.

### Remote buttons as triggers
Outside the learn window, each NEC button fires `esphome.quarto_ir_received`:

| Field | Meaning |
|---|---|
| `code` | `address:command` in hex, e.g. `C43B:F50A` |
| `repeat` | `0` for the press, then `1`, `2`, `3`… about every 0.3 s while it's held |

I use it with a projector whose volume does nothing over HDMI: its remote's volume buttons now change the AV receiver.
An example automation, with the entity and code to replace with yours:

```yaml
alias: IR – Projector remote volume up
triggers:
  - trigger: event
    event_type: esphome.quarto_ir_received
    event_data:
      code: "C43B:F50A"
actions:
  - action: media_player.volume_up
    target:
      entity_id: media_player.receiver
mode: queued
```
This also runs on every repeat while the button is held. For actions that should run once per press, such as toggling a light,
add `repeat: "0"` under `event_data`. With a receiver, set a maximum volume too.

## Known limits
- The screen warms up the case: after adding it, the temperature reads roughly 4 °C higher. The firmware doesn't correct for this.
- Only NEC remotes work as triggers. The other protocols are decoded only in the learn window.
