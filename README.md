# Nexora

Nexora is an Electron desktop community chat starter built with Supabase.

## Requirements

- Windows 10/11 (64-bit)
- Node.js 22 or newer
- npm
- A Supabase project

## Install and run

1. Open this folder in a terminal.
2. Run `npm install`.
3. Run `npm start`.

## Supabase setup

The client configuration is in `config.js`. It contains only the Supabase public/publishable client key; never put a `service_role` key in this desktop app.

In Supabase Dashboard → Authentication → URL Configuration, add this exact Redirect URL:

```
nexora://auth/callback
```

The app uses this URL to receive the email confirmation token and complete sign-in. Keep your email confirmation template using Supabase's normal confirmation URL (for example `{{ .ConfirmationURL }}`).

The database must have the Nexora tables and Row Level Security policies already installed. The app expects:
- `profiles(id, username)`
- `servers(id, name, owner_id)`
- `server_members(server_id, user_id, role)`
- `channels(id, server_id, name, type, created_at)`
- `messages(id, channel_id, user_id, content, created_at)`

## Build Windows installer

```bash
npm run dist
```

The installer is written to `dist/`.

## Current scope

This repository currently provides account sign-in/sign-up, email-confirmation deep-link handling, server creation/listing, text-channel creation, realtime text messages, profile display-name editing, and an updater check UI. Voice/video, file uploads, role management, moderation, friend requests, and direct messages are not implemented yet.
