export type RiskBand = "High risk" | "Use caution" | "No clear warning signs";

export type AnalysisPath =
  | "AI-assisted check"
  | "Basic rule check"
  | "Basic offline check";

export interface EvidenceItem {
  quote: string;
  explanation: string;
}

export interface CoreAnalysisOutput {
  risk_band: RiskBand;
  immediate_action: string;
  evidence: EvidenceItem[];
  limitation: string;
}

export interface AnalysisResult extends CoreAnalysisOutput {
  analysisPath: AnalysisPath;
  fallbackReason?: string;
}

export interface PracticeExample {
  id: string;
  label: string;
  description: string;
  message: string;
}

export const MAX_MESSAGE_LENGTH = 2000;
export const MIN_MEANINGFUL_LENGTH = 15;

export const RISK_BANDS: readonly RiskBand[] = [
  "High risk",
  "Use caution",
  "No clear warning signs",
] as const;

export const DEFAULT_LIMITATION =
  "This check reads only the wording you pasted. It cannot verify who actually sent the message or prove that it came from a real bank.";

export const PRACTICE_EXAMPLES: readonly PracticeExample[] = [
  {
    id: "threat-otp",
    label: "Threat and OTP request",
    description: "Fake account block deadline with OTP and link",
    message:
      "URGENT: Your SBI YONO account will be blocked today at 5:00 PM because your PAN KYC is incomplete. Share the 6-digit OTP sent to your mobile or update immediately at http://sbi-kyc-verify-now.example/update to avoid suspension.",
  },
  {
    id: "routine-reminder",
    label: "Routine reminder",
    description: "Standard notice pointing to an official branch or app",
    message:
      "Dear Customer, periodic KYC re-verification for your savings account is due this month. Please visit your nearest bank branch with your original Aadhaar and PAN, or check Profile > KYC Status inside your official mobile banking app. Never share your OTP or PIN with anyone.",
  },
  {
    id: "too-little-info",
    label: "Too little information",
    description: "Vague KYC message missing bank and verification details",
    message:
      "Your KYC update is pending. Kindly respond or contact our support desk soon.",
  },
  {
    id: "fake-police-call",
    label: "Fake police / digital arrest call",
    description: "Call or video call threatening arrest unless you stay on line",
    message:
      "This is the Federal Department of Justice. Your accounts are compromised. Do not disconnect, stay on camera, and transfer Rs 25000 to a safe verification account now.",
  },
] as const;
