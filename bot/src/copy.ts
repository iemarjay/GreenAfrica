/**
 * Every user-facing string.
 *
 * Centralised because these are the product: tone drifts fast when replies are
 * written inline, and anything touching points must state numbers the database
 * actually holds rather than a number the model produced.
 */

export const naira = (n: number): string => `₦${n.toLocaleString("en-NG")}`;

export const welcome = (): string =>
  [
    "♻️ *Welcome to GreenAfrica!*",
    "",
    "Drop plastic bottles in any GreenAfrica machine, scan the code on the screen, and earn Green Points you can turn into airtime or data.",
    "",
    "What should I call you? Just send your name.",
  ].join("\n");

export const menu = (name: string | null): string =>
  [
    `Hi${name ? ` ${name}` : ""} 👋 What would you like to do?`,
    "",
    "*1* – Check my points",
    "*2* – Redeem airtime or data",
    "*3* – My referral code",
    "*4* – How this works",
    "",
    "Or just send your reward code from the machine.",
  ].join("\n");

export const claimed = (points: number, total: number, pending: number): string => {
  const settling = pending > 0 ? `\n_${pending} still settling on Hedera – usually a few seconds._` : "";
  return [
    `✅ *${points} Green Point${points === 1 ? "" : "s"} added!*`,
    "",
    `Balance: *${total}* points${settling}`,
    "",
    "Reply *2* to redeem, or drop more bottles.",
  ].join("\n");
};

export const alreadyClaimed = (): string =>
  "⚠️ That code has already been used. Each code works once. If you think this is wrong, reply HELP.";

export const claimedBySomeoneElse = (): string =>
  "⚠️ That code was already claimed on another number. If someone else scanned your screen, reply HELP and we will look into it.";

export const badCode = (): string =>
  [
    "❌ I could not read that code.",
    "",
    "It looks like *A1B2-C3D4-E5F6-G7H8* – 16 characters from the machine screen. Easiest way is to scan the QR code, which fills it in for you.",
  ].join("\n");

export const expiredCode = (days: number): string =>
  `⏰ That code has expired. Codes are valid for ${days} days after you recycle.`;

export const deviceInactive = (): string =>
  "⚠️ That machine is not active right now, so I cannot credit this code. Reply HELP and we will sort it out.";

export const tooManyAttempts = (): string =>
  "⏸️ Too many code attempts. Please wait a few minutes and try again.";

export const balance = (settled: number, pending: number, lifetimePet: number): string => {
  const lines = [`🌿 *${settled + pending} Green Points*`];
  if (pending > 0) lines.push(`_${pending} of those are still settling on Hedera._`);
  lines.push("", `Bottles recycled: *${lifetimePet}*`, "", "Reply *2* to redeem.");
  return lines.join("\n");
};

export const askName = (): string => "Nice to meet you! What should I call you?";

export const nameSet = (name: string, referralCode: string): string =>
  [
    `Thanks, ${name}! You are all set. 🌱`,
    "",
    `Your referral code is *${referralCode}* – share it and you both earn when your friend recycles.`,
    "",
    "Send *HELP* any time to see the menu.",
  ].join("\n");

export const referral = (code: string, points: number): string =>
  [
    `🎁 Your referral code: *${code}*`,
    "",
    `Share it with a friend. When they recycle for the first time, you earn *${points}* points.`,
  ].join("\n");

export const howItWorks = (): string =>
  [
    "*How GreenAfrica works*",
    "",
    "1️⃣ Find a GreenAfrica machine and drop in your plastic bottles.",
    "2️⃣ Tap *Done* on the screen and scan the QR code with your phone.",
    "3️⃣ Send me the code and I credit your Green Points.",
    "4️⃣ Turn points into airtime or data any time – reply *2*.",
    "",
    "Every deposit is recorded on Hedera, so your points are verifiable and yours.",
  ].join("\n");

export const redeemAskAmount = (available: number): string =>
  [
    `You have *${available}* points to spend (1 point = ${naira(1)}).`,
    "",
    `How much airtime would you like? Send an amount between ${naira(50)} and ${naira(5000)}.`,
  ].join("\n");

export const redeemNotEnough = (available: number): string =>
  `You have *${available}* points, and the minimum redemption is ${naira(50)}. Drop a few more bottles and try again.`;

export const redeemOverBalance = (asked: number, available: number): string =>
  `You asked for ${naira(asked)} but you have *${available}* points (${naira(available)}). Send a smaller amount, or reply *NO* to cancel.`;

export const redeemPendingOnly = (pending: number): string =>
  `Your ${pending} newest points are still settling on Hedera. Give it a few seconds and try again.`;

export const redeemAskPhone = (amount: number): string =>
  [
    `${naira(amount)} airtime. Which number should I top up?`,
    "",
    "Send the number, or reply *SAME* to use this WhatsApp number.",
  ].join("\n");

export const redeemBadAmount = (): string =>
  `Please send a whole amount between ${naira(50)} and ${naira(5000)}, for example *500*.`;

export const redeemBadPhone = (): string =>
  "That does not look like a Nigerian mobile number. Send it like *08031234567*.";

export const redeemConfirm = (amount: number, phone: string, network: string): string =>
  [
    "*Confirm your redemption*",
    "",
    `Amount: *${naira(amount)}* airtime`,
    `Number: *${phone}* (${network})`,
    `Cost: *${amount}* Green Points`,
    "",
    "Reply *YES* to confirm or *NO* to cancel.",
  ].join("\n");

export const redeemSubmitted = (amount: number, phone: string): string =>
  `✅ ${naira(amount)} airtime is on its way to ${phone}. You will get a confirmation from your network shortly.`;

export const redeemFailed = (reason: string): string =>
  `❌ The redemption did not go through: ${reason}\n\nYour points have not been deducted. Please try again.`;

export const redeemCancelled = (): string => "No problem, cancelled. Your points are untouched.";

export const historyEmpty = (): string =>
  "You have not recycled yet. Find a GreenAfrica machine, drop in some bottles, and send me the code.";

export const historyList = (rows: Array<{ points: number; redeemed_at: number }>): string =>
  [
    "*Your recent deposits*",
    "",
    ...rows.map((r) => {
      const when = new Date(r.redeemed_at * 1000).toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
      });
      return `• ${when} — +${r.points} point${r.points === 1 ? "" : "s"}`;
    }),
  ].join("\n");

export const findMachine = (): string =>
  "Our machines are at partner locations across Lagos. Send HELP and our team will share the nearest one to you.";

export const genericHelp = (): string =>
  "I can credit your recycling codes, show your points, and send you airtime. Reply *HELP* for the menu.";

export const somethingWentWrong = (): string =>
  "Something went wrong on my side. Please try again in a moment — nothing was lost.";
