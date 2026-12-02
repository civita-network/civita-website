export type ActionResult = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  redirect?: string;
  retryAfter?: number;
  factorId?: string;
  qrCode?: string;
  secret?: string;
};
