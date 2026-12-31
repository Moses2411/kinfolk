import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { useAuth } from "../lib/auth";

export function WelcomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [founding, setFounding] = useState(false);

  // Members don't need onboarding — take them to their lineage.
  useEffect(() => {
    if (user?.family_node_id != null) navigate("/tree", { replace: true });
  }, [user, navigate]);

  return (
    <div className="shell">
      <div className="welcome">
        <span className="brand__mark" style={{ width: 56, height: 56, fontSize: 26, margin: "0 auto 22px" }}>K</span>
        <h1 style={{ fontSize: 36 }}>Bring every branch back together.</h1>
        <p style={{ margin: "14px auto 0", fontSize: 17, color: "var(--text-2)", maxWidth: 48, lineHeight: 1.5 }}>
          KinFolk is a living constellation of your family.
        </p>
        <p style={{ margin: "10px auto 0", fontSize: 14, color: "var(--primary)", fontWeight: 600, letterSpacing: "0.01em" }}>
          Every name kept · Every story told · Every generation connected.
        </p>

        <div className="welcome__steps">
          <div className="welcome__step">
            <span className="num">1</span>
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Found your house</h3>
            <p className="small muted">Start with you — your name becomes the root of your family's tree.</p>
          </div>
          <div className="welcome__step">
            <span className="num">2</span>
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Invite your family</h3>
            <p className="small muted">Send a one-tap link to your parents, siblings and cousins.</p>
          </div>
          <div className="welcome__step">
            <span className="num">3</span>
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Watch it light up</h3>
            <p className="small muted">Each claim becomes a star on your constellation.</p>
          </div>
        </div>

        <div className="welcome__cta">
          <button className="btn btn--primary" onClick={() => setFounding(true)}>
            Start your family
          </button>
          <button className="btn btn--ghost" onClick={() => navigate("/atlas")}>
            Just exploring
          </button>
        </div>
      </div>

      {founding && (
        <FoundHouseModal onClose={() => setFounding(false)} onCreated={() => navigate("/tree")} />
      )}
    </div>
  );
}
