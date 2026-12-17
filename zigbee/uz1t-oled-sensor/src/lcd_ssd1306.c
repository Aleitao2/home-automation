/*
 * lcd_ssd1306.c
 *
 * SSD1306 / SSD1315 / SH1106 128x64 I2C OLED driver for ZigbeeTLc.
 * Implements the lcd.h API used by app_main.c / app_ui.c, so the display is
 * driven by the normal measurement cycle and switched by the ZCL attribute
 * cluster 0x0204 / attribute 0x0106 (display_off).
 *
 * Layout (128 x 64), arranged for dual-colour panels whose top 16 px are
 * yellow: the status label lives in the yellow band, the readings below it
 * in the blue area, both horizontally centred.
 *
 *   y  0..15   pages 0-1   status label, x2   ("CONNECTED" / "NO NETWORK")
 *   y 16..39   pages 2-4   temperature,  x3   ("-23.4\xB0C")
 *   y 40..63   pages 5-7   humidity,     x3   ("45 %")
 */
#include "tl_common.h"

#if USE_DISPLAY && defined(USE_SSD1306) && USE_SSD1306

#include "chip_8258/timer.h"
#include "i2c_drv.h"
#include "lcd.h"
#include "app_main.h"

#define SSD1306_I2C_ADDR	0x3C

#define SCR_W		128
#define SCR_PAGES	8
#define PIX(x, page)	scr.display_buff[1 + (page) * SCR_W + (x)]

scr_data_t scr;

/* current state, redrawn into the framebuffer on every update */
static u8 ui_link;			// 1 = joined the network
static u8 ui_batt;			// battery percent (0..100)
static u8 ui_temp_symbol;	// TEMP_SYMBOL_C / _F / _E / _NONE

/* ---------------------------------------------------------------- font
 * 5x7, ASCII 0x20..0x7F, column-major. 480 bytes of flash.
 */
static const u8 font5x7[][5] = {
	{0x00,0x00,0x00,0x00,0x00}, // ' '
	{0x00,0x00,0x5f,0x00,0x00}, // '!'
	{0x00,0x07,0x00,0x07,0x00}, // '"'
	{0x14,0x7f,0x14,0x7f,0x14}, // '#'
	{0x24,0x2a,0x7f,0x2a,0x12}, // '$'
	{0x23,0x13,0x08,0x64,0x62}, // '%'
	{0x36,0x49,0x55,0x22,0x50}, // '&'
	{0x00,0x05,0x03,0x00,0x00}, // '''
	{0x00,0x1c,0x22,0x41,0x00}, // '('
	{0x00,0x41,0x22,0x1c,0x00}, // ')'
	{0x14,0x08,0x3e,0x08,0x14}, // '*'
	{0x08,0x08,0x3e,0x08,0x08}, // '+'
	{0x00,0x50,0x30,0x00,0x00}, // ','
	{0x08,0x08,0x08,0x08,0x08}, // '-'
	{0x00,0x60,0x60,0x00,0x00}, // '.'
	{0x20,0x10,0x08,0x04,0x02}, // '/'
	{0x3e,0x51,0x49,0x45,0x3e}, // '0'
	{0x00,0x42,0x7f,0x40,0x00}, // '1'
	{0x42,0x61,0x51,0x49,0x46}, // '2'
	{0x21,0x41,0x45,0x4b,0x31}, // '3'
	{0x18,0x14,0x12,0x7f,0x10}, // '4'
	{0x27,0x45,0x45,0x45,0x39}, // '5'
	{0x3c,0x4a,0x49,0x49,0x30}, // '6'
	{0x01,0x71,0x09,0x05,0x03}, // '7'
	{0x36,0x49,0x49,0x49,0x36}, // '8'
	{0x06,0x49,0x49,0x29,0x1e}, // '9'
	{0x00,0x36,0x36,0x00,0x00}, // ':'
	{0x00,0x56,0x36,0x00,0x00}, // ';'
	{0x08,0x14,0x22,0x41,0x00}, // '<'
	{0x14,0x14,0x14,0x14,0x14}, // '='
	{0x00,0x41,0x22,0x14,0x08}, // '>'
	{0x02,0x01,0x51,0x09,0x06}, // '?'
	{0x32,0x49,0x79,0x41,0x3e}, // '@'
	{0x7e,0x11,0x11,0x11,0x7e}, // 'A'
	{0x7f,0x49,0x49,0x49,0x36}, // 'B'
	{0x3e,0x41,0x41,0x41,0x22}, // 'C'
	{0x7f,0x41,0x41,0x22,0x1c}, // 'D'
	{0x7f,0x49,0x49,0x49,0x41}, // 'E'
	{0x7f,0x09,0x09,0x09,0x01}, // 'F'
	{0x3e,0x41,0x49,0x49,0x7a}, // 'G'
	{0x7f,0x08,0x08,0x08,0x7f}, // 'H'
	{0x00,0x41,0x7f,0x41,0x00}, // 'I'
	{0x20,0x40,0x41,0x3f,0x01}, // 'J'
	{0x7f,0x08,0x14,0x22,0x41}, // 'K'
	{0x7f,0x40,0x40,0x40,0x40}, // 'L'
	{0x7f,0x02,0x0c,0x02,0x7f}, // 'M'
	{0x7f,0x04,0x08,0x10,0x7f}, // 'N'
	{0x3e,0x41,0x41,0x41,0x3e}, // 'O'
	{0x7f,0x09,0x09,0x09,0x06}, // 'P'
	{0x3e,0x41,0x51,0x21,0x5e}, // 'Q'
	{0x7f,0x09,0x19,0x29,0x46}, // 'R'
	{0x46,0x49,0x49,0x49,0x31}, // 'S'
	{0x01,0x01,0x7f,0x01,0x01}, // 'T'
	{0x3f,0x40,0x40,0x40,0x3f}, // 'U'
	{0x1f,0x20,0x40,0x20,0x1f}, // 'V'
	{0x3f,0x40,0x38,0x40,0x3f}, // 'W'
	{0x63,0x14,0x08,0x14,0x63}, // 'X'
	{0x07,0x08,0x70,0x08,0x07}, // 'Y'
	{0x61,0x51,0x49,0x45,0x43}, // 'Z'
	{0x00,0x7f,0x41,0x41,0x00}, // '['
	{0x02,0x04,0x08,0x10,0x20}, // '\'
	{0x00,0x41,0x41,0x7f,0x00}, // ']'
	{0x04,0x02,0x01,0x02,0x04}, // '^'
	{0x40,0x40,0x40,0x40,0x40}, // '_'
	{0x00,0x03,0x05,0x00,0x00}, // '`'
	{0x20,0x54,0x54,0x54,0x78}, // 'a'
	{0x7f,0x48,0x44,0x44,0x38}, // 'b'
	{0x38,0x44,0x44,0x44,0x20}, // 'c'
	{0x38,0x44,0x44,0x48,0x7f}, // 'd'
	{0x38,0x54,0x54,0x54,0x18}, // 'e'
	{0x08,0x7e,0x09,0x01,0x02}, // 'f'
	{0x0c,0x52,0x52,0x52,0x3e}, // 'g'
	{0x7f,0x08,0x04,0x04,0x78}, // 'h'
	{0x00,0x44,0x7d,0x40,0x00}, // 'i'
	{0x20,0x40,0x44,0x3d,0x00}, // 'j'
	{0x7f,0x10,0x28,0x44,0x00}, // 'k'
	{0x00,0x41,0x7f,0x40,0x00}, // 'l'
	{0x7c,0x04,0x18,0x04,0x78}, // 'm'
	{0x7c,0x08,0x04,0x04,0x78}, // 'n'
	{0x38,0x44,0x44,0x44,0x38}, // 'o'
	{0x7c,0x14,0x14,0x14,0x08}, // 'p'
	{0x08,0x14,0x14,0x18,0x7c}, // 'q'
	{0x7c,0x08,0x04,0x04,0x08}, // 'r'
	{0x48,0x54,0x54,0x54,0x20}, // 's'
	{0x04,0x3f,0x44,0x40,0x20}, // 't'
	{0x3c,0x40,0x40,0x20,0x7c}, // 'u'
	{0x1c,0x20,0x40,0x20,0x1c}, // 'v'
	{0x3c,0x40,0x30,0x40,0x3c}, // 'w'
	{0x44,0x28,0x10,0x28,0x44}, // 'x'
	{0x0c,0x50,0x50,0x50,0x3c}, // 'y'
	{0x44,0x64,0x54,0x4c,0x44}, // 'z'
	{0x00,0x08,0x36,0x41,0x00}, // '{'
	{0x00,0x00,0x7f,0x00,0x00}, // '|'
	{0x00,0x41,0x36,0x08,0x00}, // '}'
	{0x08,0x04,0x08,0x10,0x08}, // '~'
	{0x00,0x06,0x09,0x09,0x06}, // 0x7F -> degree sign
};

#define CH_DEGREE	0x7f

/* ---------------------------------------------------------------- I2C */
/* Everything the controller forgets when it loses power. There is no display
 * on/off in here, so it is safe to resend while the panel is running. */
static const u8 ssd1306_config_cmd[] = {
	0x00,		// control byte: command stream
	0xD5, 0x80,	// clock divide
	0xA8, 0x3F,	// multiplex = 64
	0xD3, 0x00,	// display offset
	0x40,		// start line 0
	0x8D, 0x14,	// charge pump on
	0x20, 0x00,	// horizontal addressing mode
	0xA1,		// segment remap (flip horizontally)
	0xC8,		// COM scan direction remapped (flip vertically)
	0xDA, 0x12,	// COM pins: alternative, 128x64
	0x81, 0x7F,	// contrast
	0xD9, 0xF1,	// pre-charge
	0xDB, 0x40,	// VCOMH
	0xA4,		// resume from RAM
	0xA6,		// normal (not inverted)
	0x2E		// deactivate scroll
};

static const u8 ssd1306_set_window[] = {
	0x00,
	0x21, 0x00, 0x7F,	// column   0..127
	0x22, 0x00, 0x07	// page     0..7
};

static const u8 ssd1306_cmd_off[] = { 0x00, 0xAE };
static const u8 ssd1306_cmd_on[]  = { 0x00, 0xAF };

static void lcd_send(const u8 *buf, u32 len) {
	if (scr.i2c_address)
		send_i2c_bytes(scr.i2c_address, (u8 *)buf, len);
}

/* ------------------------------------------------------------ drawing */
static void clear_rows(u8 page_from, u8 page_to) {
	u32 i;
	for (i = page_from * SCR_W; i < (u32)(page_to + 1) * SCR_W; i++)
		scr.display_buff[1 + i] = 0;
}

/* draw one character, top-left at (x, page*8), magnified by scale (1..3) */
static u8 draw_char(u8 x, u8 page, char c, u8 scale) {
	u8 col, row, sx, sy;
	u8 idx = (u8)c;
	if (idx < 0x20 || idx > 0x7f)
		idx = 0x20;
	idx -= 0x20;
	for (col = 0; col < 5; col++) {
		u8 bits = font5x7[idx][col];
		for (sx = 0; sx < scale; sx++) {
			u8 px = x + col * scale + sx;
			if (px >= SCR_W)
				return SCR_W;
			for (row = 0; row < 7; row++) {
				if (!(bits & (1 << row)))
					continue;
				for (sy = 0; sy < scale; sy++) {
					u8 py = page * 8 + row * scale + sy;
					if (py >= SCR_PAGES * 8)
						continue;
					PIX(px, py >> 3) |= 1 << (py & 7);
				}
			}
		}
	}
	return x + (5 + 1) * scale;	// one blank column between glyphs
}

static u8 draw_str(u8 x, u8 page, const char *s, u8 scale) {
	while (*s)
		x = draw_char(x, page, *s++, scale);
	return x;
}

/* width of a string once rendered (no trailing inter-glyph gap) */
static u8 str_width(const char *s, u8 scale) {
	u8 n = 0;
	while (*s++)
		n++;
	if (!n)
		return 0;
	return n * 6 * scale - scale;
}

/* draw horizontally centred on the 128 px line */
static void draw_str_center(u8 page, const char *s, u8 scale) {
	u8 w = str_width(s, scale);
	draw_str(w >= SCR_W ? 0 : (SCR_W - w) / 2, page, s, scale);
}

/* signed value in tenths -> "-23.4" ; frac=0 -> "23" */
static char *fmt_x10(char *p, s16 v10, u8 frac) {
	char tmp[6];
	u8 n = 0;
	u16 v;
	if (v10 < 0) {
		*p++ = '-';
		v10 = -v10;
	}
	v = frac ? (u16)v10 : (u16)v10;
	do {
		tmp[n++] = '0' + (v % 10);
		v /= 10;
	} while (v);
	if (frac && n < 2)
		tmp[n++] = '0';		// force a leading digit before the point
	while (n) {
		n--;
		*p++ = tmp[n];
		if (frac && n == 1)
			*p++ = '.';
	}
	*p = 0;
	return p;
}

/* ---------------------------------------------------------- lcd.h API */
void init_lcd(void) {
	scr.display_off = g_zcl_thermostatUICfgAttrs.display_off;
	/* set even with no panel attached: one plugged in later needs valid frames */
	scr.display_buff[0] = 0x40;	// data-stream control byte
	clear_rows(0, 7);
	scr.i2c_address = scan_i2c_addr(SSD1306_I2C_ADDR << 1);
	if (!scr.i2c_address)
		return;
	lcd_send(ssd1306_cmd_off, sizeof(ssd1306_cmd_off));
	if (scr.display_off)
		return;
	lcd_send(ssd1306_config_cmd, sizeof(ssd1306_config_cmd));
	lcd_send(ssd1306_cmd_on, sizeof(ssd1306_cmd_on));
	lcd_send(ssd1306_set_window, sizeof(ssd1306_set_window));
	lcd_send(scr.display_buff, LCD_BUF_SIZE);
}

void update_lcd(void) {
	/* Hot-plug: look for the panel on every update, so one that was missing
	 * at boot or was unplugged is picked up as soon as it answers. */
	scr.i2c_address = scan_i2c_addr(SSD1306_I2C_ADDR << 1);
	if (!scr.i2c_address)
		return;
	if (scr.display_off) {
		lcd_send(ssd1306_cmd_off, sizeof(ssd1306_cmd_off));
		return;
	}
	/* status label in the yellow band, redrawn so it always matches state */
	clear_rows(0, 1);
	draw_str_center(0, ui_link ? "CONNECTED" : "NO NETWORK", 2);
	/* Always resend the configuration. A panel unplugged and replugged between
	 * two updates still answers on the bus, so that can't be detected, but it
	 * has lost its setup (charge pump off, display off) and would stay dark. */
	lcd_send(ssd1306_config_cmd, sizeof(ssd1306_config_cmd));
	lcd_send(ssd1306_cmd_on, sizeof(ssd1306_cmd_on));
	lcd_send(ssd1306_set_window, sizeof(ssd1306_set_window));
	lcd_send(scr.display_buff, LCD_BUF_SIZE);
}

void show_temp_symbol(u8 symbol) {
	ui_temp_symbol = symbol;
}

/* temperature, value in tenths of a degree */
void show_big_number_x10(s16 number, u8 symbol) {
	char buf[10], *p;
	ui_temp_symbol = symbol;
	clear_rows(2, 4);
	if (number > 1999)
		number = 1999;
	else if (number < -999)
		number = -999;
	p = fmt_x10(buf, number, 1);
	if (symbol == TEMP_SYMBOL_C) {
		*p++ = CH_DEGREE;
		*p++ = 'C';
	} else if (symbol == TEMP_SYMBOL_F) {
		*p++ = CH_DEGREE;
		*p++ = 'F';
	}
	*p = 0;
	draw_str_center(2, buf, 3);
}

/* humidity in whole percent */
void show_small_number(s16 number, bool percent) {
	char buf[10], *p;
	clear_rows(5, 7);
	if (number > 999)
		number = 999;
	else if (number < -99)
		number = -99;
	p = fmt_x10(buf, number, 0);
	if (percent) {
		*p++ = ' ';
		*p++ = '%';
	}
	*p = 0;
	draw_str_center(5, buf, 3);
}

void show_battery_symbol(bool state, u8 battery_level) {
#if ZIGBEE_BATT_LEVEL
	ui_batt = battery_level >> 1;	// 0..200 -> 0..100
#else
	ui_batt = battery_level;
#endif
	if (!state)
		ui_batt = 0;
}

void show_connected_symbol(bool state) {
	ui_link = state ? 1 : 0;
}

void show_ble_symbol(bool state) {
	(void)state;
}

void show_err_sensors(void) {
	clear_rows(2, 7);
	draw_str_center(2, "SENSOR", 3);
	draw_str_center(5, "ERROR", 3);
}

void show_reset_screen(void) {
	if (!scr.i2c_address)
		init_lcd();
	clear_rows(0, 7);
	draw_str_center(0, "RESET", 2);
	draw_str_center(3, "UZ-1T", 3);
	draw_str_center(6, "ZigbeeTLc", 2);
	lcd_send(ssd1306_set_window, sizeof(ssd1306_set_window));
	lcd_send(scr.display_buff, LCD_BUF_SIZE);
}

void show_ble_ota(void) {
	clear_rows(0, 7);
	draw_str_center(0, "UPDATING", 2);
	draw_str_center(3, "OTA", 3);
	lcd_send(ssd1306_set_window, sizeof(ssd1306_set_window));
	lcd_send(scr.display_buff, LCD_BUF_SIZE);
}

#ifdef USE_DISPLAY_OFF
void display_off(void) {
	lcd_send(ssd1306_cmd_off, sizeof(ssd1306_cmd_off));
}
#endif

#endif // USE_DISPLAY && USE_SSD1306
