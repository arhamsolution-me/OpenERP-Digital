import {createRoot} from "react-dom/client";
import {BrowserRouter,Routes,Route} from "react-router-dom";
import Guest from "./Guest";
import "./lan.css";
createRoot(document.getElementById("root")!).render(<BrowserRouter><Routes><Route path="/:company/menu" element={<Guest/>}/></Routes></BrowserRouter>);
