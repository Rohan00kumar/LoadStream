import Link from "next/link";

export default function WorkspaceNav() {
  return <nav className="workspace-nav" aria-label="LoadStream">
    <Link href="/">LoadStream</Link>
    <Link href="/simulate/arena">Arena</Link>
    <Link href="/simulate/scenarios">Scenarios</Link>
    <Link href="/simulate/runs">Runs</Link>
    <Link href="/simulate/api-lab">API Lab</Link>
  </nav>;
}
