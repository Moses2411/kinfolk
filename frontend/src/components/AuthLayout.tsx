import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BrandLink, ConstellationBackdrop } from "./Brand";

interface AuthLayoutProps {
  asideTitle: string;
  asideLede: string;
  marks?: string[];
  children: ReactNode;
  /** Small line under the card, e.g. back to home. */
  below?: ReactNode;
}

/** Split-screen layout shared by sign-in, recovery and invitation pages. */
export function AuthLayout({ asideTitle, asideLede, marks = [], children, below }: AuthLayoutProps) {
  return (
    <div className="auth">
      <aside className="auth__brand">
        <ConstellationBackdrop className="auth__constellation" />
        <div className="auth__brand-top">
          <BrandLink to="/" light />
        </div>
        <div className="auth__brand-copy">
          <p className="eyebrow eyebrow--light">The living heritage network</p>
          <h1>{asideTitle}</h1>
          <p className="lede">{asideLede}</p>
        </div>
        <div className="auth__brand-bottom">
          {marks.length > 0 && (
            <div className="marks">
              {marks.map((mark) => (
                <span className="mark-chip" key={mark}>
                  {mark}
                </span>
              ))}
            </div>
          )}
          <p className="auth__quote">“Every name kept · Every story told · Every generation connected.”</p>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__mobile-brand">
          <BrandLink to="/" />
        </div>
        <div className="auth__card">
          {children}
          {below ?? (
            <p className="auth__foot">
              <Link to="/">← Back to KinFolk</Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
