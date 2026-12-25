"use client";
export default function ErrorPage({ reset }: { reset: () => void }) { return <div className="page-shell"><section className="page-intro prose"><h1>This view could not be loaded.</h1><p >Load it again. If that does not help, restart the program.</p><button type="button" className="button" onClick={reset}>Try again</button></section></div>; }
