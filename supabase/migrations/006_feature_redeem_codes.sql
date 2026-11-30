-- ============================================================
-- 功能兑换码（算法解锁 / 政治解锁）
-- 在 Supabase SQL Editor 中执行此文件，可重复执行（幂等）。
--
-- 1) public.redeem_codes：兑换码池，仅服务端（SECURITY DEFINER 函数）可访问，
--    前端不授予任何权限，避免兑换码被批量扒取。
-- 2) public.user_features：用户已解锁的功能（每用户每功能一行），
--    只允许本人查询，写入只能经由 redeem_feature_code()。
-- 3) public.redeem_feature_code(p_code)：原子兑换，行锁防并发超发。
--
-- 兑换码在表内按「大写」存储；前端提交前先 trim + 转大写。
-- ============================================================

-- ---------- 表 ----------

-- 兑换码池（code 为大写形式，如 ALGO-XXXX-XXXX / POLI-XXXX-XXXX）
CREATE TABLE IF NOT EXISTS public.redeem_codes (
  -- 兑换码本体（主键即唯一约束）
  code       TEXT PRIMARY KEY,
  -- 解锁的功能：algorithm 算法 / politics 政治
  feature    TEXT NOT NULL CHECK (feature IN ('algorithm', 'politics')),
  -- 最大可用次数
  max_uses   INT NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  -- 已用次数（仅真正发放权益时 +1）
  used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  -- 过期时间：NULL 表示永久有效
  expires_at TIMESTAMPTZ NULL,
  -- 备注（渠道、批次等，仅管理端可见）
  note       TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 用户功能权益（联合主键支持 on conflict (user_id, feature) do nothing）
CREATE TABLE IF NOT EXISTS public.user_features (
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature     TEXT NOT NULL CHECK (feature IN ('algorithm', 'politics')),
  -- 记录用哪个兑换码解锁（便于追溯；手工发放时可为 NULL）
  code        TEXT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature)
);

-- ---------- RLS 与权限 ----------

-- 兑换码表：开启 RLS 且不建任何 policy，
-- 并撤销 anon / authenticated 的全部权限 => 前端（含登录用户）无法读取。
ALTER TABLE public.redeem_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.redeem_codes FROM anon, authenticated;

-- 用户权益表：仅本人可读；不建 INSERT/UPDATE policy，
-- 写入只能通过下方 SECURITY DEFINER 函数（函数以 owner 身份运行，绕过 RLS）。
ALTER TABLE public.user_features ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_features_select_own" ON public.user_features;
CREATE POLICY "user_features_select_own"
  ON public.user_features
  FOR SELECT
  USING (auth.uid() = user_id);

GRANT SELECT ON public.user_features TO authenticated;

-- ---------- 兑换函数 ----------

-- 兑换码核销 + 发放权益（原子操作）
-- 返回值统一为 jsonb：
--   失败 {"ok":false,"error":"unauthorized"|"invalid"|"expired"|"used"}
--   成功 {"ok":true,"feature":"algorithm"|"politics","already":bool}
-- 幂等：同一用户已拥有该 feature 时不再消耗次数，直接返回 already=true。
CREATE OR REPLACE FUNCTION public.redeem_feature_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_code  TEXT;
  v_row   public.redeem_codes%ROWTYPE;
  v_count INT := 0;
BEGIN
  -- 未登录：直接拒绝
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unauthorized');
  END IF;

  -- 归一化：去空白 + 转大写；空串视为无效
  v_code := upper(trim(coalesce(p_code, '')));
  IF v_code = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;

  -- 锁行：同一兑换码的并发兑换在此串行化，防止 used_count 超发
  SELECT *
    INTO v_row
    FROM public.redeem_codes
   WHERE code = v_code
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;

  -- 幂等：已拥有该功能权益，直接返回成功，不重复消耗次数
  -- （必须先于过期 / 用尽判断：同一用户重复提交同一码时应幂等成功）
  IF EXISTS (
    SELECT 1
      FROM public.user_features
     WHERE user_id = v_uid
       AND feature = v_row.feature
  ) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'feature', v_row.feature,
      'already', true
    );
  END IF;

  -- 已过期
  IF v_row.expires_at IS NOT NULL AND v_row.expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;

  -- 次数用尽
  IF v_row.used_count >= v_row.max_uses THEN
    RETURN jsonb_build_object('ok', false, 'error', 'used');
  END IF;

  -- 发放权益；并发下若他人先插入，则不再计入本次消耗
  INSERT INTO public.user_features (user_id, feature, code)
  VALUES (v_uid, v_row.feature, v_row.code)
  ON CONFLICT (user_id, feature) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- 只有真正插入（v_count > 0）时才消耗兑换码次数
  IF v_count > 0 THEN
    UPDATE public.redeem_codes
       SET used_count = used_count + 1
     WHERE code = v_row.code;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'feature', v_row.feature,
    'already', v_count = 0
  );
END;
$$;

-- 仅登录用户可调用；匿名与 public 一律无执行权限
REVOKE ALL ON FUNCTION public.redeem_feature_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_feature_code(TEXT) TO authenticated;

-- ============================================================
-- 管理员生成兑换码（在 SQL Editor 中以 postgres / service_role 执行）
-- 注意：code 必须以大写写入（函数查询前会 upper()，但保持库内一致更安全）。
-- 建议格式：
--   算法：ALGO-XXXX-XXXX
--   政治：POLI-XXXX-XXXX
-- ============================================================

-- 1) 单条生成示例
-- INSERT INTO public.redeem_codes (code, feature, max_uses, expires_at, note)
-- VALUES ('ALGO-AB12-CD34', 'algorithm', 1, now() + interval '30 days', '淘宝渠道-第 1 批')
-- ON CONFLICT (code) DO NOTHING;

-- 2) 批量生成示例（各 20 个，一次性可多次使用）
-- INSERT INTO public.redeem_codes (code, feature, max_uses, note)
-- SELECT
--   'ALGO-' || upper(substr(md5(random()::text || s.n::text), 1, 4))
--           || '-' || upper(substr(md5(random()::text || s.n::text), 5, 4)),
--   'algorithm', 1, '批量生成-算法'
-- FROM generate_series(1, 20) AS s(n)
-- ON CONFLICT (code) DO NOTHING;
--
-- INSERT INTO public.redeem_codes (code, feature, max_uses, note)
-- SELECT
--   'POLI-' || upper(substr(md5(random()::text || s.n::text), 1, 4))
--           || '-' || upper(substr(md5(random()::text || s.n::text), 5, 4)),
--   'politics', 1, '批量生成-政治'
-- FROM generate_series(1, 20) AS s(n)
-- ON CONFLICT (code) DO NOTHING;

-- 3) 常用运维查询（管理员）
-- 查看某个码的使用情况：
-- SELECT code, feature, used_count, max_uses, expires_at, note FROM public.redeem_codes WHERE code = 'ALGO-AB12-CD34';
-- 查看某用户已解锁的功能：
-- SELECT * FROM public.user_features WHERE user_id = '<uuid>';
-- 手工发放权益（不消耗兑换码）：
-- INSERT INTO public.user_features (user_id, feature) VALUES ('<uuid>', 'algorithm')
-- ON CONFLICT (user_id, feature) DO NOTHING;

-- ── 回滚（如需撤销此迁移） ──
-- DROP FUNCTION IF EXISTS public.redeem_feature_code(TEXT);
-- DROP POLICY IF EXISTS "user_features_select_own" ON public.user_features;
-- DROP TABLE IF EXISTS public.user_features;
-- DROP TABLE IF EXISTS public.redeem_codes;
