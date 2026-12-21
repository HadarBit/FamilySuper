import { SalApp } from '@/components/SalApp';
import { parseInviteToken } from '@/lib/logic';

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SalApp inviteToken={parseInviteToken(token) ?? undefined} />;
}
