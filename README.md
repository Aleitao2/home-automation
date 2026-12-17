# Home Automation — ESPHome devices

![ESPHome](https://img.shields.io/badge/ESPHome-devices-000000) ![ESP32](https://img.shields.io/badge/ESP32-esp32dev-blue)

ESPHome firmware for my Home Assistant devices. Secrets are referenced with `!secret`
and live in a `secrets.yaml` that is not part of this repo (see `esphome/secrets.example.yaml`).

## ESPHome devices

### [GoNiki Air Monitor](esphome/goniki-air-monitor.yaml)
Custom ESPHome firmware for an ESP32 air-quality monitor with a built-in display.
- **SHT3x** temperature/humidity, **SGP4x** VOC + NOx index (temperature/humidity compensated), **PMSx003** particle counts (PM0.3–PM10)
- 240×135 **ST7789** colour display drawn with a C++ lambda: two-column layout, colour-coded values, 4-step battery gauge read from four ADC inputs with moving-average filters
- Backlight controlled by a wake button and a restartable 30 s script; SNTP time

### [IR Blaster with Colour Screen](ir-blaster)
A Tuya **AVATTO S09** IR remote (WB3S / **BK7231T**) converted to ESPHome, with an added 1.54" colour screen.
- Sends and learns IR codes; keeps the original temperature/humidity sensors and LCD clock
- Any NEC remote in the room can trigger Home Assistant actions
- 240×240 **ST7789** screen on a custom bit-banged display component, because ESPHome has no SPI on this chip
- Firmware: [`esphome/quarto-ir-blaster.yaml`](esphome/quarto-ir-blaster.yaml). Wiring, flashing and usage: [`ir-blaster/`](ir-blaster)

### [Air Conditioner](esphome/air-conditioner.yaml)
Local control of a **Midea** split AC through an ESP32 on the UART service port (SMLIGHT SLWF-01Pro design, ported to ESP32).
- `midea` climate platform: modes, fan speeds, presets, swing, outdoor temperature, power usage
- Template buttons/switches for display toggle, swing step and beeper; Follow-Me service; IR transmitter
- Local web server with authentication

### Filament RFID reader
The reader and its 3D-printer / AMS automations live in the [bambu-ams-rfid](https://github.com/Aleitao2/bambu-ams-rfid) repo.

## Credits
Air-conditioner config based on [smlight-dev/slwf-01pro](https://github.com/smlight-dev/slwf-01pro).
