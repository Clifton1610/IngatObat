/**
 * WhatsApp delivery STUB.
 *
 * This only logs the message. A real integration would POST to a WhatsApp
 * Business API provider (via WHATSAPP_WEBHOOK_URL) using an approved message
 * template, and would require the user's phone number and explicit opt-in.
 * Deliberately not implemented in the MVP.
 */
export interface WhatsAppReminder {
  userId: string;
  medicationName: string;
  timeWib: string;
}

export async function sendWhatsAppReminder(reminder: WhatsAppReminder): Promise<{ delivered: false; reason: string }> {
  const target = process.env.WHATSAPP_WEBHOOK_URL ? "configured webhook" : "no webhook";
  console.log(`[whatsapp:stub] (${target}) would remind user ${reminder.userId}: ${reminder.medicationName} at ${reminder.timeWib} WIB`);
  return { delivered: false, reason: "stub" };
}
