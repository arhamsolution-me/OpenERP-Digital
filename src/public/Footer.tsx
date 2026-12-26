import { Link } from "react-router-dom";
import { ArrowUp, CircleHelp, KeyRound, LogIn, UserPlus } from "lucide-react";
import { Brand } from "./Brand";
import "../billing.css";

export function Footer() {
  return (
    <footer className="od-footer">
      <div className="np-bound">
        <div className="od-grid">
          <div>
            <Link className="od-logo" to="/"><Brand /></Link>
            <p>Start with the tools you use every day. Connect orders to stock, track payments and give each teammate access to their work.</p>
          </div>
          <div>
            <h3>Product</h3>
            <Link to="/modules">Module library</Link>
            
            <Link to="/pricing">Plans & pricing</Link>
            <Link to="/offers">Offers</Link>
            <Link to="/about">About OpenERP</Link>
          </div>
          <div>
            <h3>Industries</h3>
            <Link to="/restaurant-management">Restaurants</Link>
            <Link to="/retail-pos">Retail stores</Link>
            <Link to="/hr-payroll">HR &amp; Payroll</Link>
            <Link to="/pricing?industry=Custom">Custom plan</Link>
          </div>
          <div className="od-contact">
            <h3>Account & help</h3>
            <Link to="/login"><LogIn/>Log in</Link>
            <Link to="/register"><UserPlus/>Create account</Link>
            <Link to="/forgot-password"><KeyRound/>Reset password</Link>
            <Link to="/help"><CircleHelp/>Help center</Link>
          </div>
        </div>
        <div aria-hidden="true" className="od-watermark">OPENERP DIGITAL</div>
        <div className="od-bottom">
          <span>© {new Date().getFullYear()} OpenERP Digital</span>
          <span><img src="/devnexes.png" width="24" height="24" alt=""/>Powered by Devnexes Digital Solutions</span>
          <button onClick={()=>window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"})}>
            Back to top <ArrowUp size={16}/>
          </button>
        </div>
      </div>
    </footer>
  );
}
