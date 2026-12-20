// Authenticated server-side TSR card submission.
// Secrets: TSR_PARTNER_ID, TSR_PARTNER_KEY, TSR_API_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import CryptoJS from "https://esm.sh/crypto-js@4.2.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const allowedTelcos = new Set(["VIETTEL", "VINAPHONE", "MOBIFONE", "VNMOBI", "ZING", "GARENA", "GATE", "VCOIN"]);
const allowedAmounts = new Set([10000, 20000, 30000, 50000, 100000, 200000, 300000, 500000, 1000000]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Bạn cần đăng nhập." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const partnerId = Deno.env.get("TSR_PARTNER_ID");
  const partnerKey = Deno.env.get("TSR_PARTNER_KEY");
  const endpoint = Deno.env.get("TSR_API_URL") || "https://napthesieure.vn/chargingws/v2";
  if (!supabaseUrl || !anonKey || !serviceKey || !partnerId || !partnerKey) return json({ error: "Máy chủ chưa cấu hình TSR." }, 503);

  try {
    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Phiên đăng nhập không hợp lệ." }, 401);
    const user = authData.user;

    const body = await req.json();
    const telco = String(body.telco || "").toUpperCase();
    const amount = Number(body.amount);
    const code = String(body.code || "").trim();
    const serial = String(body.serial || "").trim();
    if (!allowedTelcos.has(telco)) return json({ error: "Nhà mạng không hợp lệ." }, 400);
    if (!allowedAmounts.has(amount)) return json({ error: "Mệnh giá không được hỗ trợ." }, 400);
    if (!/^\d{8,24}$/.test(code) || !/^\d{8,24}$/.test(serial)) return json({ error: "Mã thẻ hoặc serial không hợp lệ." }, 400);

    const requestId = "ABTSR" + crypto.randomUUID().replaceAll("-", "").toUpperCase();
    const fingerprintBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code + ":" + serial)));
    const cardFingerprint = Array.from(fingerprintBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { error: insertError } = await admin.from("tsr_card_requests").insert({
      user_id: user.id, request_id: requestId, card_fingerprint: cardFingerprint, telco, declared_amount: amount, status: "pending",
    });
    if (insertError) throw insertError;

    const payload: Record<string, string> = {
      command: "charging", partner_id: partnerId, request_id: requestId,
      telco, amount: String(amount), serial, code,
    };
    payload.sign = CryptoJS.MD5(partnerKey + code + payload.command + partnerId + requestId + serial + telco).toString();

    let provider: Record<string, unknown>;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(payload),
        signal: AbortSignal.timeout(25000),
      });
      const raw = await response.text();
      if (!response.ok) throw new Error("TSR HTTP " + response.status);
      provider = JSON.parse(raw);
    } catch (_error) {
      // Do not automatically retry: provider may already have accepted the card.
      return json({ request_id: requestId, status: "pending", message: "Đã gửi yêu cầu; đang chờ xác nhận từ TSR. Không gửi lại cùng thẻ." }, 202);
    }

    const providerStatus = Number(provider.status);
    if ([1, 2].includes(providerStatus)) {
      const receiveRaw = provider.receive_amount ?? provider.amount ?? provider.value;
      const receiveAmount = Math.round(Number(receiveRaw));
      if (!Number.isSafeInteger(receiveAmount) || receiveAmount <= 0) {
        return json({ request_id: requestId, status: "pending", message: "TSR đã phản hồi; đang chờ callback xác nhận số tiền thực nhận." }, 202);
      }
      const { data: processed, error } = await admin.rpc("process_tsr_card_result", {
        p_request_id: requestId, p_card_fingerprint: cardFingerprint, p_status: providerStatus, p_credit_amount: receiveAmount,
        p_provider_trans_id: provider.trans_id == null ? null : String(provider.trans_id),
        p_message: String(provider.message || "").slice(0, 240),
      });
      if (error) throw error;
      if (processed === true) {
        return json({ request_id: requestId, status: "success", credited: true, amount: receiveAmount, message: "Thẻ hợp lệ, ví đã được cập nhật." });
      }
      const { data: saved } = await admin.from("tsr_card_requests").select("status,credited_amount").eq("request_id", requestId).maybeSingle();
      if (saved?.status === "success") {
        return json({ request_id: requestId, status: "success", credited: true, amount: saved.credited_amount, message: "Thẻ đã được xác nhận, ví đã được cập nhật." });
      }
      if (saved?.status === "failed") return json({ request_id: requestId, status: "failed", message: "TSR từ chối giao dịch." });
      return json({ request_id: requestId, status: "pending", message: "Đang chờ callback xác nhận từ TSR." }, 202);
    }
    if ([3, 4].includes(providerStatus)) {
      await admin.rpc("process_tsr_card_result", {
        p_request_id: requestId, p_card_fingerprint: cardFingerprint, p_status: providerStatus, p_credit_amount: 0,
        p_provider_trans_id: provider.trans_id == null ? null : String(provider.trans_id),
        p_message: String(provider.message || "").slice(0, 240),
      });
      return json({ request_id: requestId, status: "failed", message: String(provider.message || "Thẻ không hợp lệ hoặc hệ thống bảo trì.") });
    }

    return json({ request_id: requestId, status: "pending", message: String(provider.message || "Thẻ đang được TSR xử lý. Vui lòng chờ kết quả.") }, 202);
  } catch (_error) {
    return json({ error: "Không thể tạo yêu cầu nạp thẻ. Vui lòng thử lại sau hoặc liên hệ hỗ trợ." }, 500);
  }
});
