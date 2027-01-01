import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BrandLink } from "./Brand";

interface AuthLayoutProps {
  /** Kept for compatibility with older recovery and invite screens. */
  asideTitle?: string;
  asideLede?: string;
  marks?: string[];
  children: ReactNode;
  /** Small line under the card, e.g. back to home. */
  below?: ReactNode;
}

/** Centered, social-style auth card shared by sign-in, recovery and invitation pages. */
export function AuthLayout({ children, below }: AuthLayoutProps) {
  return (
    <div className="auth auth--clean">
      <main className="auth__panel">
        <div className="auth__card">
          <div className="auth__logo">
            <BrandLink to="/" />
          </div>
          {children}
        </div>
        {below ?? (
          <p className="auth__foot">
            <Link to="/">Back to home</Link>
          </p>
        )}
      </main>
    </div>
  );
}
