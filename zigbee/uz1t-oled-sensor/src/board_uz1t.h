/*
 * board_uz1t.h
 * Tuya UZ-1T (TS0201) + SSD1306 128x64 I2C OLED
 *
 * Pinout from https://github.com/pvvx/ZigbeeTLc/issues/288
 * (identical to the ZY-ZTH02 board)
 */
#ifndef _BOARD_UZ1T_H_
#define _BOARD_UZ1T_H_

#include "version_cfg.h"

#if (BOARD == BOARD_UZ1T)

#define DEV_SERVICES (SERVICE_ZIGBEE | SERVICE_OTA | SERVICE_THS | SERVICE_LED | SERVICE_SCREEN)

/*
 *TLSR8258

 GPIO_PA0 - free "RXD2"
 GPIO_PA1 - free "TXD2"
 GPIO_PA7 - SWS, (debug TX)
 GPIO_PB1 - free "TXD1"
 GPIO_PB4 - KEY
 GPIO_PB7 - free "RXD1"
 GPIO_PC2 - LED
 GPIO_PC3 - SCL  (sensor + OLED)
 GPIO_PD2 - SDA  (sensor + OLED)
*/

/* The stock dump identifies this unit as _TZ3000_dnpd6ayp / TS0201, which is
 * pvvx's BOARD_TS0201WING ("Wing"). Reporting Wing/TS0201-z makes ZHA quirks
 * and the Zigbee2MQTT ZigbeeTLc converter recognise the device with no extra
 * configuration -- ("Wing","TS0201-z") is already registered upstream. */
#define BLE_MODEL_STR		"W201"
#define BLE_MAN_STR			"Wing"

#define ZCL_BASIC_MFG_NAME     {4,'W','i','n','g'}
#define ZCL_BASIC_MODEL_ID	   {8,'T','S','0','2','0','1','-','z'}

// Battery & RF Power
#define USE_BATTERY 	BATTERY_2AAA

/**********************************************************************
 * DISPLAY: SSD1306 / SSD1315 / SH1106, 128x64, I2C 0x3C
 */
#define	USE_DISPLAY				1
#define USE_SSD1306				1

// framebuffer: 1 control byte (0x40) + 128*64/8 pixel bytes
#define LCD_BUF_SIZE			(1 + 128*8)
#define LCD_CMP_BUF_SIZE		1		// full refresh, no compare buffer

#define SHOW_SMILEY				0
#define USE_DISPLAY_BATTERY_LEVEL	1	// show_battery_symbol(state, level)
#define USE_DISPLAY_CONNECT_SYMBOL	1	// show_connected_symbol(state)
#define USE_DISPLAY_OFF			1		// real panel sleep, driven from Zigbee
#define LCD_INIT_DELAY()		pm_wait_ms(100)	// OLED charge-pump settling

// BUTTON
#define BUTTON1             GPIO_PB4
#define BUTTON1_ON			0
#define PB4_FUNC			AS_GPIO
#define PB4_OUTPUT_ENABLE	0
#define PB4_INPUT_ENABLE	1
#define	PULL_WAKEUP_SRC_PB4	PM_PIN_PULLUP_1M

// I2C (sensor and OLED share the bus)
// Warning: SCL and SDA markings are swapped on the PCB
#define	USE_I2C_DRV			I2C_DRV_SOFT
#define	I2C_CLOCK			400000

// I2C - SCL
#define I2C_SCL 			GPIO_PC3
#define PC3_FUNC			AS_GPIO
#define PC3_INPUT_ENABLE	1
#define PC3_OUTPUT_ENABLE	0
#define PC3_DATA_OUT		0
#define PULL_WAKEUP_SRC_PC3	PM_PIN_PULLUP_10K

// I2C - SDA
#define I2C_SDA 			GPIO_PD2
#define PD2_FUNC			AS_GPIO
#define PD2_INPUT_ENABLE	1
#define PD2_OUTPUT_ENABLE	0
#define PD2_DATA_OUT		0
#define PULL_WAKEUP_SRC_PD2	PM_PIN_PULLUP_10K

// Sensor T&H (the TS0201-Wing board carries an SHT30)
#define USE_SENSOR_CHT8305		0
#define USE_SENSOR_CHT8215		0
#define USE_SENSOR_AHT20_30		0
#define USE_SENSOR_SHT4X		0
#define USE_SENSOR_SHTC3		0
#define USE_SENSOR_SHT30		1

// LED
// TS0201-Wing wires the LED to VCC -> active low. If your LED is lit solid
// after flashing, swap these two values (the ZY-ZTH02 variant is 1 / 0).
#define LED_ON				0
#define LED_OFF				1
#define GPIO_LED			GPIO_PC2
#define PC2_FUNC	  		AS_GPIO
#define PC2_OUTPUT_ENABLE	1
#define PC2_INPUT_ENABLE	1
#define PC2_DATA_OUT		LED_OFF

// VBAT
#define SHL_ADC_VBAT		C5P
#define GPIO_VBAT			GPIO_PC5
#define PC5_INPUT_ENABLE	0
#define PC5_DATA_OUT		1
#define PC5_OUTPUT_ENABLE	1
#define PC5_FUNC			AS_GPIO

// UART
#if ZBHCI_UART
	#error please configurate uart PIN!!!!!!
#endif

// DEBUG
#if UART_PRINTF_MODE
	#define	DEBUG_INFO_TX_PIN	    GPIO_SWS
#endif

#endif // BOARD == BOARD_UZ1T
#endif /* _BOARD_UZ1T_H_ */
