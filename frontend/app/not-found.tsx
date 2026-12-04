import Link from "next/link";
export default function NotFound() { return <div className="page-shell"><section className="page-intro"><p className="eyebrow">404 / Unknown trajectory</p><h1>This page is outside the workbench.</h1><p className="lead">Choose a laboratory to continue your analysis.</p><Link className="button" href="/tools">Open laboratories</Link></section></div>; }
