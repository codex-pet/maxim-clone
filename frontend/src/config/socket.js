import { io } from 'socket.io-client';

let socketInstance = null;

export function getSocket() {
  const apiUrl = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
  if (!apiUrl) return null;

  if (!socketInstance) {
    socketInstance = io(apiUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });
  } else if (!socketInstance.connected) {
    socketInstance.connect();
  }

  return socketInstance;
}
