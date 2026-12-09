/// <reference types="@vicinae/api">

/*
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 */

type ExtensionPreferences = {
  /** Week Starts On - First day of the week, used for "this week", "next week" and similar periods. */
	"weekStartsOn"?: "1" | "0";

	/** Meaning of "Next <Weekday>" - Whether "next Friday" means the upcoming Friday or the Friday of the following week. */
	"nextWeekday"?: "upcoming" | "following-week";

	/** Default Event Duration - Duration of events created from a single date with a time. */
	"defaultDuration"?: "15" | "30" | "60" | "90" | "120";

	/** Create Events In - Where new events are sent by default. */
	"eventTarget"?: "ics" | "google" | "outlook";

	/** Browser - Browser used for Google Calendar and Outlook.com links. Leave empty to use your desktop's default browser. */
	"browser"?: import("@vicinae/api").Application;
}

declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Command: Parse date / time */
	export type WhenIs = Omit<ExtensionPreferences, never> & {
		
	}

	/** Command: Create Event */
	export type CreateEvent = Omit<ExtensionPreferences, never> & {
		
	}
}

declare namespace ToolPreferences {
  
}

declare namespace Arguments {
  /** Command: Parse date / time */
	export type WhenIs = {
		/** e.g. two Fridays from now */
		"phrase"?: string
	}

	/** Command: Create Event */
	export type CreateEvent = {
		/** e.g. friday 9-5 */
		"when"?: string
	}
}