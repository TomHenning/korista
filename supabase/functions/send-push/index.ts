// Supabase Edge Function «send-push»: encrypts and sends Web Push messages for the files
// Worker. Encrypting takes about 1 ms of CPU per device, more than a free Cloudflare Worker
// may use for a message to the whole choir; an Edge Function may use 2 s (docs/DESIGN.md).
// The Worker decides who gets what and calls this with the shared PUSH_SECRET.
//
// This file only runs on Supabase (Deno); the logic and its tests are in handler.ts. The npm
// version below must match package-lock.json (test/sendPushFunction.test.ts checks it).
import { buildPushHTTPRequest } from 'npm:@pushforge/builder@2.0.5';
import { handleSendPush } from './handler.ts';

Deno.serve((request) =>
  handleSendPush(
    request,
    {
      PUSH_SECRET: Deno.env.get('PUSH_SECRET') ?? '',
      VAPID_PRIVATE_KEY: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
      VAPID_SUBJECT: Deno.env.get('VAPID_SUBJECT') ?? '',
    },
    buildPushHTTPRequest,
  ),
);
