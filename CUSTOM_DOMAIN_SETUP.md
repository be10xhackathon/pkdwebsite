# Custom Domain Setup (Vercel)

This app is ready for custom domain deployment on Vercel.

## 1. Deploy the app

1. Push this repository to GitHub.
2. In Vercel, create a new project from this repo.
3. Build settings:
   - Framework: `Vite`
   - Build command: `npm run build`
   - Output directory: `dist`
4. Add required environment variables in Vercel:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
5. Deploy.

## 2. Add your custom domain in Vercel

1. Open project in Vercel.
2. Go to `Settings` -> `Domains`.
3. Add:
   - root domain: `yourdomain.com`
   - subdomain: `www.yourdomain.com`

## 3. DNS records at your domain registrar

Add these records exactly:

- `A` record:
  - Host/Name: `@`
  - Value: `76.76.21.21`

- `CNAME` record:
  - Host/Name: `www`
  - Value: `cname.vercel-dns.com`

Wait for DNS propagation (usually a few minutes, sometimes longer).

## 4. Set primary domain

In Vercel `Settings` -> `Domains`, choose:

- Primary domain: `www.yourdomain.com` or `yourdomain.com` (your preference)
- Enable redirect from the other domain.

## 5. HTTPS

Vercel will auto-provision SSL certificates once DNS is correct.

