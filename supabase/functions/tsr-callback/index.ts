// TSR card top-up callback. Public endpoint: provider authenticates with callback_sign.
// Set TSR_PARTNER_KEY, TSR_PARTNER_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY as Edge Function secrets.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import CryptoJS from "https://esm.sh/crypto-js@4.2.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

Deno.serve(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const partnerKey = Deno.env.get("TSR_PARTNER_KEY");
  const partnerId = Deno.env.get("TSR_PARTNER_ID");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!partnerKey || !partnerId || !supabaseUrl || !serviceKey) return json({ error: "Server is not configured" }, 503);

  try {
    let fields: Record<string, string> = {};
    if (req.method === "GET") {
      new URL(req.url).searchParams.forEach((v, k) => { fields[k] = v; });
    } else {
      const type = req.headers.get("content-type") || "";
      if (type.includes("application/json")) {
        const body = await req.json();
        for (const [k, v] of Object.entries(body ?? {})) fields[k] = String(v ?? "");
      } else {
        const form = await req.formData();
        form.forEach((v, k) => { fields[k] = String(v); });
      }
    }

    const code = fields.code || "";
    const serial = fields.serial || "";
    const suppliedSign = (fields.callback_sign || fields.sign || "").toLowerCase();
    const expectedSign = CryptoJS.MD5(partnerKey + code + serial).toString();
    if (!code || !serial || !suppliedSign || !safeEqual(suppliedSign, expectedSign)) {
      return json({ error: "Invalid callback signature" }, 401);
    }
    if (fields.partner_id && fields.partner_id !== partnerId) return json({ error: "Invalid partner" }, 401);

    const requestId = fields.request_id || "";
    const fingerprintBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code + ":" + serial)));
    const cardFingerprint = Array.from(fingerprintBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    const status = Number(fields.status);
    if (!requestId || ![1, 2, 3, 4, 99].includes(status)) return json({ error: "Invalid callback data" }, 400);

    // Never log or persist card PIN/serial. Match callback to our server-created request.
    const creditRaw = fields.receive_amount || fields.amount || fields.value || "";
    const creditAmount = creditRaw === "" ? 0 : Math.round(Number(creditRaw));
    if ((status === 1 || status === 2) && (!Number.isSafeInteger(creditAmount) || creditAmount <= 0)) {
      return json({ error: "Missing verified receive amount" }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await supabase.rpc("process_tsr_card_result", {
      p_request_id: requestId,
      p_card_fingerprint: cardFingerprint,
      p_status: status,
      p_credit_amount: creditAmount,
      p_provider_trans_id: fields.trans_id || null,
      p_message: (fields.message || fields.msg || "").slice(0, 240),
    });
    if (error) throw error;
    return json({ received: true, processed: data === true });
  } catch (_error) {
    // Do not log callback body: it may contain card credentials.
    return json({ error: "Callback processing failed" }, 500);
  }
});
