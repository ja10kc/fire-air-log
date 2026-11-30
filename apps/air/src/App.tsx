import { Login, NotRegistered, useAuthState, useCurrentMission, usePersistedState, type Role } from '@fal/shared';
import Setup from './screens/Setup';
import Standby from './screens/Standby';
import Input from './screens/Input';
import Locator from './screens/Locator';
import UpdateBanner from './components/UpdateBanner';

export type AirRole = Extract<Role, 'input' | 'locator'>;

export default function App() {
  const auth = useAuthState();
  // 役割は最初の1回だけ選び、端末内に保存する
  const [role, setRole] = usePersistedState<AirRole | null>('fal.role', null);
  // ログインと台帳の確認が済んでから、今の出動の監視を始める
  const current = useCurrentMission(auth.member ? auth.user?.uid : null);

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

  return (
    <>
      <UpdateBanner />
      {!role ? (
        <Setup deviceName={name} onPick={setRole} />
      ) : current.loading ? (
        <div className="splash">読み込み中…</div>
      ) : !current.missionId ? (
        // 待機中：散水入力端末は出動開始ボタン、位置送信端末は出動開始を待つ
        <Standby role={role} deviceName={name} onChangeRole={() => setRole(null)} />
      ) : role === 'input' ? (
        <Input key={current.missionId} missionId={current.missionId} deviceName={name} />
      ) : (
        <Locator key={current.missionId} missionId={current.missionId} deviceName={name} />
      )}
    </>
  );
}
