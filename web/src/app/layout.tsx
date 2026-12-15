import { Instrument_Serif, Inter } from "next/font/google";
import "./styles.css";

const display = Instrument_Serif({ weight: "400", subsets: ["latin"], variable: "--instrument" });
const text = Inter({ weight: ["300", "400", "500", "600"], subsets: ["latin"], variable: "--inter" });

export const metadata = {
  title: "Rueda · Bolsa de Santiago",
  description: "Análisis fundamental de acciones chilenas",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL" className={`${display.variable} ${text.variable}`}>
      <body className="font-sans tabular-nums">{children}</body>
    </html>
  );
}
