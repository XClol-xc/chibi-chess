// Сеть без своего сервера: публичный MQTT-брокер, тема на каждую комнату.
// Комната = короткий код в ссылке. Хост — авторитет: он ведёт партию
// и рассылает состояние. Гость присылает только намерение хода.
//
// mqtt.js грузится только когда реально нужна комната.

const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const PREFIX = 'chibichess/v1';
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function makeRoomCode() {
  let s = '';
  for (let i = 0; i < 7; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

export function makeClientId() {
  return Math.random().toString(36).slice(2, 10);
}

// openRoom({ code, id, onState, onIn, onDirect, onStatus })
//  onState(state)   — состояние партии (retained, приходит сразу после подписки)
//  onIn(msg)        — сообщения гостей хосту
//  onDirect(msg)    — личные сообщения хоста конкретному гостю
export function openRoom({ code, id, onState, onIn, onDirect, onStatus }) {
  return import('mqtt').then((mod) => {
    const mqtt = mod.default || mod;
    return openWith(mqtt, { code, id, onState, onIn, onDirect, onStatus });
  });
}

function openWith(mqtt, { code, id, onState, onIn, onDirect, onStatus }) {
  return new Promise((resolve, reject) => {
    const base = `${PREFIX}/${code}`;
    const client = mqtt.connect(BROKER, {
      clientId: 'cc_' + id,
      clean: true,
      reconnectPeriod: 2500,
      connectTimeout: 12000,
      keepalive: 30,
      // если вкладку закрыли без «Выйти» — брокер сам скажет остальным
      will: {
        topic: `${base}/in`,
        payload: JSON.stringify({ t: 'bye', id, from: id }),
        qos: 0,
        retain: false,
      },
    });

    let opened = false;
    let closed = false;

    client.on('connect', () => {
      client.subscribe([base, `${base}/in`, `${base}/out/${id}`], { qos: 0 });
      if (!opened) {
        opened = true;
        onStatus && onStatus('online');
        resolve(api);
      } else {
        onStatus && onStatus('reconnect');
      }
    });

    client.on('reconnect', () => onStatus && onStatus('reconnect'));
    client.on('close', () => {
      if (!closed) onStatus && onStatus('offline');
    });
    client.on('error', (e) => {
      if (!opened) reject(e);
      else onStatus && onStatus('error');
    });

    client.on('message', (topic, payload) => {
      let msg;
      try {
        msg = JSON.parse(payload.toString());
      } catch {
        return;
      }
      if (topic === base) onState && onState(msg);
      else if (topic === `${base}/in`) onIn && onIn(msg);
      else if (topic === `${base}/out/${id}`) onDirect && onDirect(msg);
    });

    const api = {
      id,
      code,
      publishState(state) {
        client.publish(base, JSON.stringify(state), { retain: true, qos: 0 });
      },
      publishIn(msg) {
        client.publish(`${base}/in`, JSON.stringify(msg), { qos: 0 });
      },
      sendTo(peer, msg) {
        client.publish(`${base}/out/${peer}`, JSON.stringify(msg), { qos: 0 });
      },
      clearState() {
        client.publish(base, '', { retain: true, qos: 0 });
      },
      close() {
        closed = true;
        try {
          client.end(false);
        } catch {}
      },
    };
  });
}
