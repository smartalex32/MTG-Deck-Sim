// Values as people read them.

/** "1 card", "2 cards". */
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

const moment = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const dateTime = (date: string) => moment.format(new Date(date));
export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const errorText = (error: unknown) => (error instanceof Error ? error.message : "That did not work. Try again.");
