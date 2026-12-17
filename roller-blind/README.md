# Motorized Roller Blind

![status](https://img.shields.io/badge/status-working-brightgreen) ![ESPHome](https://img.shields.io/badge/ESPHome-firmware-000000) ![ESP32](https://img.shields.io/badge/ESP32-esp32dev-blue)

Motorizes an ordinary bead-chain roller blind (2.0 m wide × 1.8 m tall) and controls it from Home Assistant.
A NEMA 17 stepper pulls the blind's **own chain** through a 3D-printed **25:1 planetary gearbox**, so the blind
itself isn't modified.

Firmware: [`esphome/roller-blind.yaml`](../esphome/roller-blind.yaml)

**Status:** working. The motor lifts and lowers the blind, and the limit switch stops it. The firmware doesn't track
position, so Home Assistant gets buttons, not a cover with a percentage.

<img src="images/case.jpg" width="380" alt="Motorized roller blind unit on the wall, with the bead chain around its pulley and a push button on the front">

*The unit on the wall, with the rear cap off: the motor and the electronics are on the right.*

## Features

- **Hardware step pulses.** ESPHome's `a4988` stepper sends at most one step per main loop, so Wi-Fi traffic can make the
  timing uneven. Here the ESP32's LEDC peripheral generates the STEP signal, up to 19 kHz.
- **1/16 microstepping**, clearly quieter than 1/4 step on this motor.
- **Speed ramps** (150 RPM/s), so the motor passes quickly through its resonance band.
- **Physical button** that works without Wi-Fi or Home Assistant: press to move, press again to stop, and the next
  press goes the other way.
- **Hall-sensor limit switch:** stops the pulses at once, without a ramp, and can block the direction that runs into it.
- **Motor released when stopped:** no holding current or heat. The blind's own chain clutch has to hold the fabric.

## Home Assistant entities

| Entity | What it does |
|---|---|
| Forward / Backward / Stop | Move the blind; Stop ramps down, then releases the motor |
| Speed | 5–200 RPM at the motor, can be changed while moving. Returns to 15 RPM at boot |
| Limit Direction | Which direction runs into the limit: Any, Forward or Backward. Saved in the ESP32 |
| Limit Sensor | On when the magnet is at the sensor |
| Toggle Button | State of the physical button |
| Running | On while the motor turns |

## Hardware

| Part | Used here |
|---|---|
| Board | ESP32 Dev Module |
| Driver | HR4988SQ module (A4988 pin-compatible), `R100` sense resistors, with a heat sink above about 1 A |
| Motor | NEMA 17 SL42STH34-1334A: 34 mm body, 1.33 A per phase, 2.1 Ω, about 0.22 N·m |
| Supply | 24 V for the motor, with a 24 V → 5 V DC-DC converter for the ESP32 |
| Limit switch | Digital Hall sensor, output LOW with the magnet there, and a magnet. Mine is the sensor board from an iRobot wheel motor |
| Other | Push button, 100 µF capacitor (35 V or more), 10 kΩ resistor |

<img src="images/motor.jpg" width="300" alt="NEMA 17 motor with the label SL42STH34-1334A"> <img src="images/hall-sensor.jpg" width="225" alt="Hall sensor board screwed to its 3D-printed base">

*The motor, and the Hall sensor board on its printed base.*

If you use another Hall sensor, pick one that switches off again when the magnet leaves. Latching types stay on until they
see the opposite pole, so they don't work as a limit switch here.

## Wiring

<img src="images/electronics.jpg" width="420" alt="ESP32, driver with heat sink and DC-DC converter on the printed holder">

*The ESP32, the driver with its heat sink, and the DC-DC converter on the printed holder.*

| Driver pin | Connect to |
|---|---|
| VMOT, GND | 24 V supply, with the 100 µF capacitor across them **right at the module** |
| VDD, GND | ESP32 3V3 and GND |
| STEP | GPIO 25 |
| DIR | GPIO 26 |
| EN | GPIO 27, plus 10 kΩ from EN to 3V3 to keep the motor off while the ESP32 boots |
| SLP + RST | Joined together, and to 3V3 |
| MS1, MS2, MS3 | 3V3 (1/16 step) |
| 1A/1B, 2A/2B | One motor coil on each pair |

| Input | ESP32 |
|---|---|
| Push button | GPIO 32 to GND |
| Hall sensor output | GPIO 18 (internal pull-up) |

All grounds must be joined. GPIO 18 takes 3.3 V at most: if the Hall module has its own pull-up resistor, power it from 3V3.

**Motor coils:** this motor has a 6-pin connector, and the coils are normally on pins 1–4 and 3–6, with 2 and 5 unused.
Check with a multimeter, motor unplugged: each coil reads about 2.1 Ω, with no connection between the two.

**Never connect or disconnect the motor while the driver is powered.** It can destroy the driver.

## Setting the current limit

Do this before connecting the motor. On A4988-type drivers:

`Vref = current × 8 × Rs`

With `R100` resistors (0.1 Ω), 0.64 V gives 0.8 A and 0.80 V gives 1.0 A. Measure Vref between GND and the metal of the
trimmer screw. This is the A4988 formula, assumed to apply to the HR4988SQ clone too.

This blind needed the maximum this module reaches, **0.84 V (about 1.05 A)**; at 0.6 V the motor couldn't lift it.
At that current, fit the heat sink and check the driver and motor temperature. Never go above the motor's rated 1.33 A.

## Gearbox

Starting the blind takes about **3.1 kg** of pull on the chain, too much for the original single-stage 5:1 gearbox with
this motor. This version has two 5:1 stages.

| Gear | Teeth |
|---|---|
| Sun | 8 |
| Planets (3 per stage) | 12 |
| Ring (internal, shared by both stages) | 32 |

- Module is about 1.155, with planet centres 11.55 mm from the axis.
- **Planet spacing is 117° / 117° / 126°, not 120°.** With 8 + 32 teeth, three planets can't mesh at equal spacing: they bind.
- The motor sun gear has an M3 grub screw on the shaft flat, so it can't slip.
- The main housing is 81 mm long, with M3 heat-set inserts for the end caps. The end of the motor sits inside the rear cap.

At 200 RPM the motor moves the chain at about 11 mm/s.

**Hardware for the gearbox**

| Item | Qty |
|---|---|
| M5×45 socket head bolt + regular M5 nut (output shaft) | 1 + 1 |
| M3×18 screws + M3 lock nuts (second stage) | 3 + 3 |
| M3×12 screws (first stage) | 3 |
| M3×6 grub screw + M3 square nut (motor sun) | 1 + 1 |
| M3 heat-set inserts + M3 screws (end caps) | 8 + 8 |
| 683ZZ bearings (second-stage planets) | 6 |

## 3D-printed parts

The files are in [`stl/`](stl). One complete build needs **25 pieces**:

| File | Print | What it is |
|---|---|---|
| [`main-housing.stl`](stl/main-housing.stl) | 1 | The case: holds the gearbox, the motor and the push button |
| [`gearbox-housing.stl`](stl/gearbox-housing.stl) | 1 | Gearbox body with the 32-tooth ring for both stages |
| [`motor-sun-gear.stl`](stl/motor-sun-gear.stl) | 1 | 8-tooth gear on the motor shaft, with the grub screw and nut pocket |
| [`intermediate-carrier.stl`](stl/intermediate-carrier.stl) | 1 | Holds the first-stage planets; its 8-tooth gear drives the second stage |
| [`output-carrier.stl`](stl/output-carrier.stl) | 1 | Holds the second-stage planets and the M5 output bolt |
| [`planet-gear.stl`](stl/planet-gear.stl) | **6** | 12-tooth planets, 3 per stage |
| [`planet-bushing-a.stl`](stl/planet-bushing-a.stl) | **3** | First-stage planets, deep side of the bore |
| [`planet-bushing-b.stl`](stl/planet-bushing-b.stl) | **3** | First-stage planets, shallow side of the bore |
| [`chain-pulley-half-1.stl`](stl/chain-pulley-half-1.stl) | 1 | Chain wheel, first half |
| [`chain-pulley-half-2.stl`](stl/chain-pulley-half-2.stl) | 1 | Chain wheel, second half |
| [`front-cap.stl`](stl/front-cap.stl) | 1 | End cap on the chain wheel side |
| [`rear-cap.stl`](stl/rear-cap.stl) | 1 | End cap on the motor side |
| [`button-cap.stl`](stl/button-cap.stl) | 1 | Cap of the push button, with the up/down arrows |
| [`esp32-driver-holder.stl`](stl/esp32-driver-holder.stl) | 1 | Holder for the ESP32 and the driver |
| [`hall-sensor-base.stl`](stl/hall-sensor-base.stl) | 1 | Base of the limit sensor case |
| [`hall-sensor-cover.stl`](stl/hall-sensor-cover.stl) | 1 | Cover of the limit sensor case |

The second-stage planets run on 683ZZ bearings, so they don't need bushings.

The wall mounting plate isn't included here: get it from the [original model](https://makerworld.com/en/models/109868).

**Printing:** PETG or ASA, not PLA, because a sunny window can go above 50 °C. Housing at 0.2 mm layers, gears at
0.12–0.16 mm, at least 4 perimeters. Print one planet, one bushing and one insert hole first to check the fit.

## Setup

1. Copy [`esphome/secrets.example.yaml`](../esphome/secrets.example.yaml) to `secrets.yaml` in your ESPHome folder and fill in
   `wifi_ssid`, `wifi_password` and `api_encryption_key`.
2. Wire everything except the motor, and set the current limit.
3. Flash `roller-blind.yaml` over USB the first time. Later updates go over Wi-Fi, encrypted with the API key.
4. Power off, connect the motor, power on and press Forward at 15 RPM. If it buzzes without turning, the coil pairs are mixed.
5. Test the limit before relying on it: run the motor **away** from the end stop and hold the magnet to the sensor. It must stop.
   Then set Limit Direction to the direction that runs into the limit.

A broken sensor wire reads as "no magnet", so the limit switch **won't** stop the motor in that case.

**Safety:** a hanging chain loop is a strangulation hazard for children. Fix the lower end of the chain to the wall.

## Credits

Based on [MakerWorld model 109868](https://makerworld.com/en/models/109868) (CC BY-NC-SA 4.0), a chain-driven blind controller
for ESP8266 and Tasmota. The planet gear, both chain pulley halves and the front cap come from that model. The other parts are modified or new, and the
firmware is new. Everything in `stl/` is shared under the same [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) license.
