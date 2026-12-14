/**
 * CHANGE THIS to your backend address.
 *  - Cloud (Render):           'https://your-app-name.onrender.com'
 *  - Emulator + local backend: 'http://10.0.2.2:8080'      (debug builds only)
 *  - Phone + local backend:    'http://<laptop-wifi-ip>:8080' (debug builds only, same Wi-Fi)
 */
export const API_URL = 'https://secure-chat-app-hljn.onrender.com';

export const WS_URL = API_URL.replace(/^http/, 'ws') + '/ws';

/** Free cloud servers sleep when idle and need up to ~60 s to wake up. */
export const REQUEST_TIMEOUT_MS = 75_000;
