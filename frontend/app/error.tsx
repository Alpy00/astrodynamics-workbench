"use client";
export default function ErrorPage({ reset }: { reset: () => void }) { return <div className="page-shell"><section className="page-intro"><h1>This view could not be loaded.</h1><p className="lead">Try loading it again. If the problem persists, restart the local workbench.</p><button type="button" className="button" onClick={reset}>Try again</button></section></div>; }
