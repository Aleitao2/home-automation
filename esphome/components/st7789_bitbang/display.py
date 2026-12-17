from esphome import pins
import esphome.codegen as cg
from esphome.components import display
import esphome.config_validation as cv
from esphome.const import (
    CONF_CS_PIN,
    CONF_DC_PIN,
    CONF_HEIGHT,
    CONF_ID,
    CONF_INVERT_COLORS,
    CONF_LAMBDA,
    CONF_PAGES,
    CONF_RESET_PIN,
    CONF_WIDTH,
)

CONF_CLK_PIN = "clk_pin"
CONF_MOSI_PIN = "mosi_pin"
CONF_OFFSET_X = "offset_x"
CONF_OFFSET_Y = "offset_y"
CONF_MAX_FLUSH_TIME = "max_flush_time"

st7789_bitbang_ns = cg.esphome_ns.namespace("st7789_bitbang")
ST7789BitBang = st7789_bitbang_ns.class_(
    "ST7789BitBang", display.DisplayBuffer
)

CONFIG_SCHEMA = cv.All(
    display.FULL_DISPLAY_SCHEMA.extend(
        {
            cv.GenerateID(): cv.declare_id(ST7789BitBang),
            cv.Required(CONF_CLK_PIN): pins.gpio_output_pin_schema,
            cv.Required(CONF_MOSI_PIN): pins.gpio_output_pin_schema,
            cv.Required(CONF_DC_PIN): pins.gpio_output_pin_schema,
            cv.Optional(CONF_RESET_PIN): pins.gpio_output_pin_schema,
            cv.Optional(CONF_CS_PIN): pins.gpio_output_pin_schema,
            cv.Optional(CONF_WIDTH, default=240): cv.int_range(min=1, max=320),
            cv.Optional(CONF_HEIGHT, default=240): cv.int_range(min=1, max=320),
            cv.Optional(CONF_OFFSET_X, default=0): cv.int_range(min=0, max=320),
            cv.Optional(CONF_OFFSET_Y, default=0): cv.int_range(min=0, max=320),
            cv.Optional(CONF_INVERT_COLORS, default=True): cv.boolean,
            # Longest time one loop() may spend pushing pixels, so Wi-Fi/API/UART stay responsive.
            cv.Optional(
                CONF_MAX_FLUSH_TIME, default="15ms"
            ): cv.positive_time_period_milliseconds,
        }
    ).extend(cv.polling_component_schema("5s")),
    cv.has_at_most_one_key(CONF_PAGES, CONF_LAMBDA),
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await display.register_display(var, config)

    cg.add(var.set_clk_pin(await cg.gpio_pin_expression(config[CONF_CLK_PIN])))
    cg.add(var.set_mosi_pin(await cg.gpio_pin_expression(config[CONF_MOSI_PIN])))
    cg.add(var.set_dc_pin(await cg.gpio_pin_expression(config[CONF_DC_PIN])))
    if CONF_RESET_PIN in config:
        cg.add(var.set_reset_pin(await cg.gpio_pin_expression(config[CONF_RESET_PIN])))
    if CONF_CS_PIN in config:
        cg.add(var.set_cs_pin(await cg.gpio_pin_expression(config[CONF_CS_PIN])))

    cg.add(var.set_dimensions(config[CONF_WIDTH], config[CONF_HEIGHT]))
    cg.add(var.set_offsets(config[CONF_OFFSET_X], config[CONF_OFFSET_Y]))
    cg.add(var.set_invert_colors(config[CONF_INVERT_COLORS]))
    cg.add(var.set_max_flush_time(config[CONF_MAX_FLUSH_TIME]))

    await display.add_writer(var, config)
