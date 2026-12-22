
"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Database, Lock } from "lucide-react"
import Link from "next/link"
import { useToast } from "@/hooks/use-toast"

export default function LoginPage() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [confirmationEmail, setConfirmationEmail] = useState("")
  const [resendingConfirmation, setResendingConfirmation] = useState(false)
  const { login, resendSignupConfirmation } = useAuth()
  const router = useRouter()
  const { toast } = useToast()

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const { offlineReady } = await login(username, password)
      if (!offlineReady) {
        toast({
          title: "Signed in",
          description: "You are signed in, but this device could not prepare offline password sign-in.",
        })
      }
      router.push("/dashboard")
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Access Denied",
        description: error.message || "Invalid credentials. Please try again."
      })
    } finally {
      setLoading(false)
    }
  }

  const handleResendConfirmation = async () => {
    if (!confirmationEmail.trim()) {
      toast({
        variant: "destructive",
        title: "Email required",
        description: "Enter the email address used to register.",
      })
      return
    }

    setResendingConfirmation(true)
    try {
      await resendSignupConfirmation(confirmationEmail)
      toast({
        title: "Confirmation code requested",
        description: "If this account still needs confirmation, a new code should arrive shortly.",
      })
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Could not request confirmation",
        description: error instanceof Error ? error.message : "Please try again later.",
      })
    } finally {
      setResendingConfirmation(false)
    }
  }

  return (
    <div 
      className="relative min-h-screen flex items-center justify-center p-4 font-body bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/login_bg.png')" }}
    >
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs" />
      <Card className="relative z-10 w-full max-w-md border border-white/20 bg-slate-900/40 backdrop-blur-xl shadow-2xl rounded-2xl text-white">
        <CardHeader className="text-center space-y-2 pb-4">
          <div className="flex justify-center mb-1">
            <h1 className="text-4xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-sky-300 to-blue-500 uppercase">
              UPshop
            </h1>
          </div>
          <CardTitle className="text-xl font-extrabold text-slate-200 tracking-wider uppercase">
            Sign in to UPshop
          </CardTitle>
          <div className="w-16 h-1 bg-gradient-to-r from-cyan-500 to-blue-600 mx-auto rounded-full mt-1 mb-2" />
        </CardHeader>
        <form onSubmit={handleLogin}>
          <CardContent className="space-y-5 pt-2">
            <div className="space-y-2">
              <Label htmlFor="username" className="font-bold text-xs uppercase tracking-wider text-slate-300">
                Username
              </Label>
              <Input 
                id="username" 
                type="text"
                autoComplete="username"
                placeholder="Enter your username"
                className="h-12 border-white/20 bg-slate-950/50 text-white placeholder:text-slate-400 focus:border-blue-400 focus:ring-blue-400/50 rounded-xl"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required 
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="font-bold text-xs uppercase tracking-wider text-slate-300">Password</Label>
              <Input 
                id="password" 
                type="password" 
                placeholder="••••••••" 
                className="h-12 border-white/20 bg-slate-950/50 text-white placeholder:text-slate-400 focus:border-blue-400 focus:ring-blue-400/50 rounded-xl"
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                required 
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-6 pt-6 pb-8">
            <Button className="w-full h-12 text-lg font-bold bg-blue-600/90 hover:bg-blue-600 text-white border border-white/20 shadow-lg shadow-blue-900/50 rounded-xl transition-all" type="submit" disabled={loading}>
              {loading ? "Authenticating..." : "SIGN IN"}
            </Button>
            <div className="text-center space-y-2 animate-in fade-in duration-200">
              <p className="text-sm font-medium text-slate-300">
                First time here? <Link href="/signup" className="text-blue-400 font-bold hover:underline underline-offset-4 decoration-2">Register Business</Link>
              </p>
            </div>
            <div className="w-full space-y-3 border-t border-white/10 pt-5">
              <Label htmlFor="confirmation-email" className="block text-center text-xs font-medium text-slate-300">
                Didn&apos;t receive a confirmation code?
              </Label>
              <Input
                id="confirmation-email"
                type="email"
                autoComplete="email"
                placeholder="Email used to register"
                className="h-11 border-white/20 bg-slate-950/50 text-white placeholder:text-slate-400 focus:border-blue-400 focus:ring-blue-400/50 rounded-xl"
                value={confirmationEmail}
                onChange={(e) => setConfirmationEmail(e.target.value)}
              />
              <Button
                className="w-full border border-white/20 bg-slate-800/80 text-sm text-slate-100 hover:bg-slate-700"
                type="button"
                disabled={resendingConfirmation}
                onClick={() => void handleResendConfirmation()}>
                {resendingConfirmation ? "Requesting..." : "RESEND CONFIRMATION CODE"}
              </Button>
              <p className="text-center text-xs text-slate-300">
                Have a code?{" "}
                <Link
                  href={confirmationEmail.trim()
                    ? `/verify-email?email=${encodeURIComponent(confirmationEmail.trim())}`
                    : "/verify-email"}
                  className="font-semibold text-blue-400 hover:underline">
                  Enter it here
                </Link>
              </p>
            </div>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
