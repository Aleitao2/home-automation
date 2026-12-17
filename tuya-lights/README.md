# Tuya Bulbs → Local Lights

![status](https://img.shields.io/badge/status-working-brightgreen) ![ESPHome](https://img.shields.io/badge/ESPHome-firmware-000000) ![BK7231N](https://img.shields.io/badge/BK7231N-LibreTiny-blue) ![Home Assistant](https://img.shields.io/badge/Home%20Assistant-integrated-41BDF5)

Two generic Tuya Wi-Fi bulbs that would no longer pair with the cloud, now running **ESPHome** and controlled
locally from Home Assistant:

| Device | What it is now | Firmware |
|---|---|---|
| **Quarto Bulb 1** | The original 15 W RGB + white bulb, with a daily light rhythm that runs inside the bulb | [`quarto-bulb-1.yaml`](../esphome/quarto-bulb-1.yaml), [`quarto_bulb_rhythm.h`](../esphome/quarto_bulb_rhythm.h) |
| **Quarto LED Strip** | Only the Wi-Fi module of the second bulb, reused as a controller for a 12 V CCT strip and a mains LED strip | [`quarto-led-strip.yaml`](../esphome/quarto-led-strip.yaml) |

For the dashboard there are two custom cards, a rhythm editor and a colour wheel: [`card/quarto-rhythm-card.js`](card/quarto-rhythm-card.js).

> ⚠️ **Mains voltage.** The power board inside these bulbs is usually **not isolated from mains**. Never connect a
> USB-serial adapter or a PC while the bulb is on mains. Flash the module on its own, from a 3.3 V supply.

## The module: CB2L (BK7231N)

Both use the Tuya **CB2L** module with a Beken **BK7231N**, which ESPHome supports through its `bk72xx` platform.
The bulb drives its LEDs with plain PWM, with no LED driver chip.

| Power board with the CB2L module | LED board |
|---|---|
| <img src="images/bulb-power-board-cb2l.jpg" width="340" alt="Bulb power board with the white CB2L Wi-Fi module at the top"> | <img src="images/bulb-led-board.jpg" width="340" alt="Round LED board with RGB, cold white and warm white LEDs"> |

| Pin | Bulb | LED strip controller |
|---|---|---|
| P8 | Red | Relay driver (mains strip) |
| P7 | Green | Free / optional push button to GND |
| P6 | Blue | Free |
| P26 | Cold white | Warm white MOSFET |
| P24 | Warm white | Cold white MOSFET |

The bulb's pin map came from the Tuya configuration stored in its original firmware. Other bulbs can use a different
module or pin map, so check yours first.

## Flashing

Tools: a 3.3 V USB-serial adapter (CH340 here) and [`ltchiptool`](https://github.com/libretiny-eu/ltchiptool).

| CB2L wired for flashing | CH340 adapter (HW-597) |
|---|---|
| <img src="images/cb2l-uart-wiring.jpg" width="340" alt="Back of the CB2L module with wires on the UART and power pads and a capacitor across the supply"> | <img src="images/usb-serial-adapter.jpg" width="340" alt="CH340 USB-serial adapter"> |

1. Take the module off the power board and solder wires to **RX1**, **TX1**, **3V3** and **GND**. The adapter's TX goes to RX1 and its RX to TX1. A wire that only rests on a pad causes random dropouts.
2. Power the module from a separate **3.3 V supply (≥ 500 mA)**. Wi-Fi current peaks are too much for the CH340's own 3.3 V output. Join the grounds, and put a 100 µF capacitor across 3V3 and GND at the module.
3. Back up the original firmware. When `ltchiptool` waits for the chip, cut the module's power for a second, or briefly touch the **CEN** pad to GND:
   ```
   ltchiptool -v flash read -d COM6 -t 180 bk7231n original.bin
   ```
   **The backup contains your Wi-Fi password and Tuya keys. Never share it.**
4. Compile the YAML in ESPHome, then write the `.uf2`:
   ```
   ltchiptool -v flash write -d COM6 -t 180 firmware.uf2
   ```
   If the write keeps failing, add `-b 115200`.
5. Test Wi-Fi and every colour channel before closing the case. Later updates go over the air.

The compiled `.uf2` also contains your Wi-Fi password.

## Bulb: daily rhythm and power-on preset

The schedule, the clock and the logic are in the bulb, so the rhythm keeps working when Home Assistant is down.

- **Curve mode:** brightness and colour temperature glide between points through the day.
- **Windows mode:** a fixed level inside time windows, with a configurable fade when each one starts. Outside them the light is left alone.
- **It never turns the light on or off.** Turning the light on normally goes straight to the level for that time.
- **A manual change pauses it.** Changing brightness or colour from anywhere turns the rhythm off until you turn it back on.
- **Power-on preset:** when power returns, the bulb shows a saved preset. Only the *Save power-on state* button changes it, so everyday changes don't wear the flash.
- RGB and white LEDs are never on together, which protects the 15 W supply.

| Entity | What it does |
|---|---|
| `light.quarto_bulb_1` | The light: RGB or 2700–6500 K |
| `switch.quarto_bulb_1_rhythm` | Rhythm on/off |
| `select.quarto_bulb_1_rhythm_mode` | `Curve` or `Windows` |
| `text.quarto_bulb_1_rhythm_curve` | Curve points: `HHMM,brightness,colour;...` |
| `text.quarto_bulb_1_rhythm_windows` | Windows: `HHMM-HHMM,brightness,colour;...` |
| `number.quarto_bulb_1_rhythm_fade` | Fade in minutes when a window starts |
| `sensor.quarto_bulb_1_rhythm_status` | Current state, e.g. `Curva · 41% · 4448 K` |
| `button.quarto_bulb_1_save_power_on_state` | Saves the current light as the power-on preset |
| `sensor.quarto_bulb_1_power_on_state` | Shows the saved preset |

Brightness is 1–100 %. Colour is 0–100 %, from 2700 K (0) to 6500 K (100). For example,
`0700,60,70;1200,100,100;2300,5,0`. Each schedule holds up to 255 characters, about 20 curve points.

### Dashboard cards

[`quarto-rhythm-card.js`](card/quarto-rhythm-card.js) has two cards and needs no other add-ons.
Copy it to `/config/www/` and add `/local/quarto-rhythm-card.js` as a dashboard resource (JavaScript module).

```yaml
type: custom:quarto-rhythm-card       # 24 h dial: drag points around for time, outward for brightness
device: quarto_bulb_1                 # entity ids are derived from this name
```
```yaml
type: custom:quarto-color-wheel-card  # full colour wheel plus warm and cold white buttons
entity: light.quarto_bulb_1
```

The card labels and status texts are in Portuguese.

## LED strip controller

| Entity | What it controls | After a power cut |
|---|---|---|
| `light.quarto_led_strip_cct` | 12 V CCT strip: brightness and colour temperature | Last state |
| `light.quarto_led_strip_ac` | Mains strip through a relay: on/off | **Always off** |

### Low-voltage wiring

```
12 V PSU (+) ──┬── CCT strip common +12 V
               └── buck 12 V → 3.3 V (≥ 500 mA) ── CB2L 3V3 / GND

CB2L P26 ── 100 Ω ──┬── gate Q1     drain → strip WARM (–)    source → GND
                    └── 10 kΩ → GND
CB2L P24 ── 100 Ω ──┬── gate Q2     drain → strip COLD (–)    source → GND
                    └── 10 kΩ → GND
CB2L P8  ── 20 kΩ ───── base 2N3904   collector → relay module IN   emitter → GND

The relay module also needs its 5 V supply. All grounds are joined.
```

- **Q1, Q2:** N-MOSFETs that are fully on with a 3.3 V gate, such as AO3400 or IRLB8721. IRF540 and IRFZ44N need about 10 V.
- **10 kΩ pull-downs:** they keep the strip dark while the chip boots.
- **Relay:** a 5 V low-trigger module (SRD-05VDC-SL-C). Don't wire P8 straight to IN, because 3.3 V can't fully turn off a 5 V input. The 2N3904 pulls IN low when P8 is high, so the firmware needs no `inverted: true`.
- **Strip type:** 3 wires (common +, cold –, warm –). Two-wire strips that reverse polarity need an H-bridge instead.
- **Power supply:** the firmware keeps the total output at one channel's worth of current, so size the 12 V supply for one channel, plus the electronics and 20–30 % margin.
- Set `cold_kelvin` and `warm_kelvin` at the top of the YAML to match the strip's label.

<img src="images/relay-module.jpg" width="340" alt="5 V relay module SRD-05VDC-SL-C with its three screw terminals">

*Relay terminals: 常开 = NO, 公共端 = COM, 常闭 = NC (not used).*

### Mains wiring

```
L ── fuse ──┬── relay COM    relay NO ──┬── AC strip L
            └── manual switch ──────────┘
N ───────────────────────────────────────── AC strip N
```

- The manual switch works without Wi-Fi. Home Assistant can't see it, so the entity can show off while the strip is lit.
- Fuse the mains input before the power supply, relay and switch. Use a relay and switch rated for mains, earth any metal parts and fit strain relief on both cables.
- Keep the mains side physically apart from the 12 V side, with at least 6 mm of gap or a barrier.

### Follow the bulb's rhythm

The strip has no rhythm of its own. This example automation copies the bulb's level to the CCT strip while the rhythm
is on. It never turns the strip on, and changing the strip by hand turns the rhythm off. It needs Home Assistant
running, and it reads the level from the rhythm status text, so update it if you translate those texts in the firmware.

<details>
<summary>Example automation</summary>

```yaml
alias: Luzes – Ritmo na Fita CCT
description: >-
  One rhythm for the bulb and the CCT strip. While switch.quarto_bulb_1_rhythm is on, copies the bulb's
  level (sensor.quarto_bulb_1_rhythm_status, e.g. 'Curva · 15% · 2845 K') to the strip; never turns the
  strip on. When a person changes the strip's brightness or white, turns the rhythm off (the bulb's
  firmware does the same for the bulb).
triggers:
- trigger: state
  entity_id: sensor.quarto_bulb_1_rhythm_status
  id: level
# The bulb publishes the new level just before the switch reads on, so the level trigger alone misses it.
- trigger: state
  entity_id: switch.quarto_bulb_1_rhythm
  to: 'on'
  id: rhythm_on
# A preset turns the strip on and pauses the rhythm at the same time: let the pause arrive first.
- trigger: state
  entity_id: light.quarto_led_strip_cct
  to: 'on'
  for: 00:00:01
  id: strip_on
- trigger: state
  entity_id: light.quarto_led_strip_cct
  attribute: brightness
  id: strip_changed
- trigger: state
  entity_id: light.quarto_led_strip_cct
  attribute: color_temp_kelvin
  id: strip_changed
conditions:
- condition: state
  entity_id: switch.quarto_bulb_1_rhythm
  state: 'on'
- condition: state
  entity_id: light.quarto_led_strip_cct
  state: 'on'
actions:
- choose:
  - conditions:
    - condition: trigger
      id: strip_changed
    sequence:
    # Only a person's change while the strip was already on; this automation's own changes have no user.
    - condition: template
      value_template: >-
        {{ trigger.from_state is not none and trigger.from_state.state == 'on'
        and trigger.to_state is not none and trigger.to_state.context.user_id is not none }}
    - action: switch.turn_off
      target:
        entity_id: switch.quarto_bulb_1_rhythm
  default:
  - variables:
      level: "{{ states('sensor.quarto_bulb_1_rhythm_status') | regex_findall('(\\d+)% · (\\d+) K') }}"
      was: "{{ trigger.from_state.state if trigger.id == 'level' and trigger.from_state else '' }}"
      fade: >-
        {% if was.startswith('Curva ·') %}30{% elif was.startswith('Janela') %}{{
        (states('number.quarto_bulb_1_rhythm_fade') | float(0) * 60) | int }}{% else %}1.5{% endif %}
  # No level in the text: outside a window, empty curve, unavailable.
  - condition: template
    value_template: '{{ level | length > 0 }}'
  - action: light.turn_on
    target:
      entity_id: light.quarto_led_strip_cct
    data:
      brightness_pct: '{{ level[0][0] | int }}'
      color_temp_kelvin: '{{ level[0][1] | int }}'
      transition: '{{ fade | float }}'
mode: queued
max: 5
```

</details>

## Setup

1. Copy the firmware files you need from [`esphome/`](../esphome) to your ESPHome folder. The bulb needs both the YAML and `quarto_bulb_rhythm.h`.
2. Fill in `secrets.yaml` from [`secrets.example.yaml`](../esphome/secrets.example.yaml).
3. Change the time zone in the bulb's YAML, then compile and flash.
4. Add the devices in Home Assistant, then the cards and the example automation if you want them.
