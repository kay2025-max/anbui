-- Add optional product artwork URL for storefront cards.
alter table public.products add column if not exists image_url text;
comment on column public.products.image_url is 'Optional public HTTPS image URL displayed on the ANBUI storefront product card.';
