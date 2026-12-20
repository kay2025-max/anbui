// Supabase Edge Function: generic SePay-style webhook receiver.
// Configure BANK_WEBHOOK_SECRET, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as Edge Function secrets.
// Never put these secrets in frontend files or commit them to GitHub.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("BANK_WEBHOOK_SECRET");
  const supplied = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || supplied !== secret) return new Response("Unauthorized", { status: 401 });

  try {
    const body = await req.json();
    // Adapt these field names to the exact webhook payload from your bank/payment provider.
    const content = String(body.content ?? body.transferContent ?? body.description ?? "");
    const amount = Number(body.transferAmount ?? body.amount);
    const reference = String(body.id ?? body.referenceCode ?? body.transactionId ?? "");
    const code = content.match(/\bAB[A-F0-9]{12}\b/i)?.[0]?.toUpperCase();
    if (!code || !Number.isSafeInteger(amount) || amount <= 0 || !reference) {
      return new Response(JSON.stringify({ received: true, credited: false, reason: "Unmatched transaction" }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await supabase.rpc("process_bank_deposit", {
      p_deposit_code: code, p_amount: amount, p_bank_reference: reference
    });
    if (error) throw error;
    return new Response(JSON.stringify({ received: true, credited: data === true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("bank webhook error", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
