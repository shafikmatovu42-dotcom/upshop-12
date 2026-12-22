"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { useToast } from "@/hooks/use-toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export default function VerifyEmailPage() {
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const { verifySignupCode, resendSignupConfirmation } = useAuth()
  const router = useRouter()
  const { toast } = useToast()

  useEffect(() => {
    const emailFromUrl = new URLSearchParams(window.location.search).get("email")
    if (emailFromUrl) setEmail(emailFromUrl)
  }, [])

  const handleVerify = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setVerifying(true)
    try {
      await verifySignupCode(email, code)
      toast({
        title: "Email confirmed",
        description: "Your account is ready.",
      })
      router.replace("/dashboard")
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Could not confirm email",
        description: error instanceof Error ? error.message : "Please check the code and try again.",
      })
    } finally {
      setVerifying(false)
    }
  }

  const handleResend = async () => {
    setResending(true)
    try {
      await resendSignupConfirmation(email)
      toast({
        title: "Code requested",
        description: "If this account still needs confirmation, a new code should arrive shortly.",
      })
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Could not resend code",
        description: error instanceof Error ? error.message : "Please try again later.",
      })
    } finally {
      setResending(false)
    }
  }

  return (
    <div
      className="relative min-h-screen flex items-center justify-center p-4 font-body bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/login_bg.png')" }}
    >
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs" />
      <Card className="relative z-10 w-full max-w-md border border-white/20 bg-slate-900/70 backdrop-blur-xl shadow-2xl rounded-2xl text-white">
        <CardHeader className="text-center space-y-2">
          <CardTitle className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-sky-300 to-blue-500">
            Confirm your email
          </CardTitle>
          <CardDescription className="text-slate-300">
            Enter the six-digit code sent to your email address.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleVerify}>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="verification-email" className="text-slate-200">Email address</Label>
              <Input
                id="verification-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-12 border-white/20 bg-slate-950/50 text-white placeholder:text-slate-400 rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="verification-code" className="text-slate-200">Confirmation code</Label>
              <Input
                id="verification-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                required
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                className="h-12 border-white/20 bg-slate-950/50 text-center text-xl tracking-[0.5em] text-white placeholder:text-slate-500 rounded-xl"
              />
            </div>
            <Button
              type="submit"
              className="w-full h-12 text-base font-bold bg-blue-600/90 hover:bg-blue-600 text-white rounded-xl"
              disabled={verifying}
            >
              {verifying ? "VERIFYING..." : "VERIFY EMAIL"}
            </Button>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button
              type="button"
              variant="outline"
              className="w-full border-white/20 bg-slate-800/80 text-slate-100 hover:bg-slate-700"
              disabled={resending}
              onClick={() => void handleResend()}
            >
              {resending ? "SENDING..." : "RESEND CODE"}
            </Button>
            <Link href="/login" className="text-sm text-blue-300 hover:underline">
              Back to sign in
            </Link>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
