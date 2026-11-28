import { Login, NotRegistered, useAuthState } from '@fal/shared';
import Monitor from './Monitor';

export default function App() {
  const auth = useAuthState();
  if (auth.loading) return <div className="splash">読み込み中…</div>;
  if (!auth.user) return <Login title="空中消火 基地モニター" />;
  if (!auth.member)
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは members 台帳に登録されていません。Firebase コンソールで members に登録してください。"
      />
    );
  if (auth.member.role !== 'base')
    return (
      <NotRegistered
        uid={auth.user.uid}
        detail="このアカウントは機上iPad用です。基地PCでは、基地用（role が base）のアカウントでログインしてください。"
      />
    );
  return <Monitor operatorDevice={auth.member.name} />;
}
