import { useState, type CSSProperties, type FormEvent } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './firebase';

const box: CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: '#0E1116',
  color: '#E8ECF1',
  fontFamily: "'Noto Sans JP', system-ui, sans-serif",
  padding: 24,
  boxSizing: 'border-box',
};
const card: CSSProperties = {
  width: '100%',
  maxWidth: 440,
  background: '#161B23',
  border: '1px solid #2A313C',
  borderRadius: 16,
  padding: 28,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};
const input: CSSProperties = {
  height: 52,
  fontSize: 18,
  padding: '0 14px',
  background: '#0E1116',
  color: '#E8ECF1',
  border: '1px solid #3A4350',
  borderRadius: 10,
};
const button: CSSProperties = {
  height: 60,
  fontSize: 20,
  fontWeight: 800,
  background: '#1E6FD9',
  color: '#fff',
  border: 0,
  borderRadius: 12,
  cursor: 'pointer',
};

function messageFor(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'メールアドレスまたはパスワードが違います。';
    case 'auth/network-request-failed':
      return '通信できません。電波状況を確認してください。';
    case 'auth/too-many-requests':
      return '試行回数が多すぎます。しばらく待ってから再度お試しください。';
    default:
      return `ログインできませんでした（${code}）。`;
  }
}

export function Login({ title }: { title: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError(messageFor((err as { code?: string }).code ?? 'unknown'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={box}>
      <form style={card} onSubmit={submit}>
        <h1 style={{ margin: 0, fontSize: 26 }}>{title}</h1>
        <p style={{ margin: 0, color: '#9AA4B2', fontSize: 14, lineHeight: 1.6 }}>
          この端末用のアカウントでログインしてください。ログインは初回の1回だけで、以降は自動で保持されます。
        </p>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
          メールアドレス
          <input
            style={input}
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
          パスワード
          <input
            style={input}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <div style={{ color: '#FFC266', fontSize: 15 }}>{error}</div>}
        <button style={{ ...button, opacity: busy ? 0.6 : 1 }} type="submit" disabled={busy}>
          {busy ? 'ログイン中…' : 'ログイン'}
        </button>
      </form>
    </div>
  );
}

/** members 台帳に登録されていない、または役割が違うアカウントのとき */
export function NotRegistered({ uid, detail }: { uid: string; detail: string }) {
  return (
    <div style={box}>
      <div style={card}>
        <h1 style={{ margin: 0, fontSize: 22 }}>この端末はまだ使えません</h1>
        <p style={{ margin: 0, lineHeight: 1.7 }}>{detail}</p>
        <p style={{ margin: 0, color: '#9AA4B2', fontSize: 13, wordBreak: 'break-all' }}>ユーザー UID：{uid}</p>
        <button style={{ ...button, background: '#252C37' }} onClick={() => signOut(auth)}>
          ログアウト
        </button>
      </div>
    </div>
  );
}
