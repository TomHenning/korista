import { supabase } from './supabase';
import { isIos, isStandalone } from './install';

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'unavailable' | 'off' | 'on';

// The service worker is missing in the dev server and can fail to install; without a
// limit the state would never be known.
const SERVICE_WORKER_TIMEOUT_MS = 10_000;

function urlBase64ToUint8Array(base64url: string): Uint8Array {
  // Pad with '=' to make length a multiple of 4
  let padded = base64url;
  while (padded.length % 4 !== 0) {
    padded += '=';
  }
  // Replace URL-safe characters with standard Base64
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  // Decode using atob
  const binary = atob(base64);
  const length = binary.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isPushSupported(): boolean {
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosNeedingInstall(): boolean {
  return isIos() && !isStandalone();
}

export async function getPushState(): Promise<PushState> {
  if (!isPushSupported()) {
    return 'unsupported';
  }
  if (isIosNeedingInstall()) {
    return 'needs-install';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), SERVICE_WORKER_TIMEOUT_MS)),
  ]);
  if (!reg) {
    return 'unavailable';
  }
  const sub = await reg.pushManager.getSubscription();
  if (!sub) {
    return 'off';
  }
  // The browser can hold a subscription the server never stored; then nothing arrives.
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint')
    .eq('endpoint', sub.endpoint)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ? 'on' : 'off';
}

export async function enablePush(): Promise<void> {
  if (!isPushSupported()) {
    throw new Error('push not supported');
  }

  const key = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!key || key === '') {
    throw new Error('missing VAPID key');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('push permission not granted');
  }

  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
  });

  const json = sub.toJSON();
  if (!json || !json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('subscription missing required fields');
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    throw new Error(error?.message || 'no authenticated user');
  }

  // Members may insert and delete their own rows but not update them, so an earlier row
  // for this browser is replaced. Another member's row is left alone, and the insert fails.
  const { error: deleteError } = await supabase.from('push_subscriptions').delete().eq('endpoint', json.endpoint);
  if (deleteError) {
    throw new Error(deleteError.message);
  }
  const { error: insertError } = await supabase.from('push_subscriptions').insert({
    user_id: data.user.id,
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
    user_agent: navigator.userAgent,
  });
  if (insertError) {
    throw new Error(insertError.message);
  }
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();

  if (!sub) {
    return;
  }

  const endpoint = sub.endpoint;
  await sub.unsubscribe();

  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) {
    throw new Error(error.message);
  }
}
