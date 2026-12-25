import Link from "next/link";

export default function NotFound() {
  return <div className="page-shell"><section className="page-intro prose"><h1>Nothing orbits here</h1><p>This address does not lead to a page. Every module is listed on one page.</p><p style={{ marginTop: 18 }}><Link className="button" href="/tools">Open all modules</Link></p></section></div>;
}
