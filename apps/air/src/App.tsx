import { Login, NotRegistered, useAuthState, usePersistedState, type Role } from '@fal/shared';
import Setup from './screens/Setup';
import Input from './screens/Input';
import Locator from './screens/Locator';
import UpdateBanner from './components/UpdateBanner';

export interface Session {
  missionId: string;
  role: Extract<Role, 'input' | 'locator'>;
}

export default function App() {
  const auth = useAuthState();
  // 出動IDと役割は端末内に保存し、再読み込み・再起動後も同じ画面で再開する
  const [session, setSession] = usePersistedState<Session | null>('fal.session', null);

  if (auth.loading) return <div className="splash">読み込み中…</div>;
  if (!auth.user) return <Login title="空中消火ログ（機上）" />;
  if (!auth.member)
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは members 台帳に登録されていません。Firebase コンソールで members に登録してください。"
      />
    );
  if (auth.member.role !== 'air')
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは基地PC用です。機上のiPadでは、機上用（role が air）のアカウントでログインしてください。"
      />
    );

  const name = auth.member.name;
  const exit = () => setSession(null);

  return (
    <>
      <UpdateBanner />
      {!session && <Setup deviceName={name} onStart={setSession} />}
      {session?.role === 'input' && <Input missionId={session.missionId} deviceName={name} onExit={exit} />}
      {session?.role === 'locator' && <Locator missionId={session.missionId} deviceName={name} onExit={exit} />}
    </>
  );
}
