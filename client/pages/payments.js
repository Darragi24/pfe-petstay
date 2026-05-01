import { useState, useEffect, useContext } from "react";
import { AuthContext } from "../context/AuthContext";
import { useRouter } from "next/router";
import { FiCreditCard, FiClock, FiCheckCircle, FiAlertCircle } from "react-icons/fi";
import Navbar from "../components/navbar";

export default function PaymentsPage() {
  const { user, token, loading: authLoading } = useContext(AuthContext);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stripeAvailable, setStripeAvailable] = useState(true);
  const [isConfirming, setIsConfirming] = useState(false);
  const router = useRouter();

  const parseJsonSafe = async (res) => {
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return res.json();
    }
    const text = await res.text();
    throw new Error(text || `Unexpected response content type: ${contentType}`);
  };

  // --- 1. MOVE THIS HERE (Outside of useEffect) ---
  const fetchToPay = async () => {
    setLoading(true);
    try {
      if (!token) throw new Error("Authentication token is missing. Please login again.");
      const res = await fetch("http://localhost:5000/api/bookings/my-bookings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data?.message || "Failed to load bookings.");
      }
      // Filter for bookings that are accepted or completed
      setBookings(data.filter((b) => b.status === "accepted" || b.status === "completed"));
    } catch (err) {
      const message = err?.message || "Error fetching payments.";
      setError(message);
      console.error("Error fetching payments:", err);
    } finally {
      setLoading(false);
    }
  };

  // 2. Initial data load
  useEffect(() => {
    if (!authLoading && !user) {
      setBookings([]);
      setError("");
      setLoading(false);
      router.replace("/");
      return;
    }

    if (user) {
      fetchToPay();
    }
  }, [user, authLoading]);

  useEffect(() => {
    const fetchStripeStatus = async () => {
      try {
        const res = await fetch("http://localhost:5000/api/payments/status");
        const data = await parseJsonSafe(res);
        setStripeAvailable(Boolean(data.stripeConfigured));
        if (!data.stripeConfigured) {
          setError("Stripe is not configured on the server. Payments are unavailable until STRIPE_SECRET_KEY is set.");
        }
      } catch (err) {
        const message = err?.message || "Failed to check Stripe status.";
        setError(message);
        console.error("Failed to check Stripe status:", err);
      }
    };

    fetchStripeStatus();
  }, []);

  useEffect(() => {
    const syncPayment = async () => {
      if (router.query.payment !== "success") return;
      if (!user) return;

      if (!token) {
        setError("Authentication token is missing. Please login again.");
        return;
      }
      const sessionId = router.query.session_id;

      if (sessionId) {
        setIsConfirming(true);
        try {
          const res = await fetch("http://localhost:5000/api/payments/confirm-session", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ sessionId }),
          });

          const data = await parseJsonSafe(res);
          if (!res.ok) {
            throw new Error(data?.error || data?.message || "Failed to confirm payment.");
          }
        } catch (err) {
          const message = err?.message || "Unable to confirm payment.";
          setError(message);
          console.error("Payment confirmation error:", err);
        } finally {
          setIsConfirming(false);
        }
      }

      fetchToPay();
      const timer = setTimeout(() => {
        console.log("Webhook sync: Refreshing payment status...");
        fetchToPay();
      }, 3000);

      const urlTimer = setTimeout(() => {
        router.replace("/payments", undefined, { shallow: true });
      }, 6000);

      return () => {
        clearTimeout(timer);
        clearTimeout(urlTimer);
      };
    };

    syncPayment();
  }, [router.query.payment, router.query.session_id, user]);

  const handleCheckout = async (bookingId) => {
    try {
      if (!token) {
        throw new Error("You must be logged in to complete payment.");
      }
      if (!stripeAvailable) {
        throw new Error("Stripe is not configured. Payments are temporarily unavailable.");
      }
      const res = await fetch("http://localhost:5000/api/payments/create-session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data?.error || data?.message || "Failed to initialize payment.");
      }
      if (!data.url) {
        throw new Error("Stripe session URL missing from server response.");
      }
      window.location.href = data.url;
    } catch (err) {
      const message = err?.message || "Payment failed to initialize.";
      setError(message);
      console.error(message);
    }
  };

  if (authLoading || !user) return <div style={{ textAlign: "center", marginTop: "50px" }}>Loading Payments...</div>;
  if (loading) return <div style={{ textAlign: "center", marginTop: "50px" }}>Loading Payments...</div>;

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#f8fafc", padding: "20px" }}>
      <Navbar />
      <h1 style={{ display: "flex", alignItems: "center", gap: "10px", color: "#0f766e", marginTop: "20px" }}>
        <FiCreditCard color="#0f766e" /> Billing & Payments
      </h1>
      <p style={{ color: "#6b7280", marginBottom: "16px" }}>Manage your pet stay invoices and transaction history.</p>
      <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", backgroundColor: "#d1fae5", border: "1px solid #86efac", padding: "16px", borderRadius: "12px", marginBottom: "24px" }}>
        <FiAlertCircle color="#047857" size={24} />
        <div style={{ color: "#065f46", fontSize: "0.95rem" }}>
          Click <strong>Pay Now</strong> on any accepted stay card below to pay for that booking. If the stay is already paid, it will show <strong>Paid</strong>.
          <div style={{ marginTop: "6px", color: "#155e75" }}>
            If you want to view this page again later, go to <strong>/payments</strong> or use the Payments menu in the app navigation.
          </div>
        </div>
      </div>
      {error && (
        <div style={{ marginBottom: "16px", padding: "14px 18px", backgroundColor: "#fee2e2", color: "#991b1b", borderRadius: "10px", border: "1px solid #fecaca" }}>
          <strong>Payment issue:</strong> {error}
        </div>
      )}

      {/* --- SUCCESS BANNER --- */}
      {router.query.payment === "success" && (
        <div style={{ 
          padding: "15px", 
          backgroundColor: "#d1fae5", 
          color: "#065f46", 
          borderRadius: "8px", 
          marginBottom: "20px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          border: "1px solid #34d399"
        }}>
          <FiCheckCircle size={20} /> 
          <strong>{isConfirming ? "Confirming payment..." : "Transaction Successful!"}</strong> Your payment has been confirmed and the status is updated.
        </div>
      )}

      {bookings.length === 0 ? (
        <div style={{ textAlign: "center", padding: "40px", backgroundColor: "#f3f4f6", borderRadius: "12px" }}>
          <FiCheckCircle size={40} color="#9ca3af" />
          <p style={{ marginTop: "10px", color: "#4b5563" }}>All caught up! No pending payments.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {bookings.map((booking) => (
            <div 
              key={booking._id} 
              style={{
                display: "flex", 
                justifyContent: "space-between", 
                alignItems: "center", 
                padding: "20px", 
                backgroundColor: "#fff", 
                borderRadius: "12px", 
                border: "1px solid #e5e7eb",
                boxShadow: "0 2px 8px rgba(15,118,110,0.12)"
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: "18px" }}>Stay for {booking.pet?.name || "Pet"}</h3>
                <p style={{ margin: "4px 0", color: "#6b7280", fontSize: "14px" }}>
                  Host: {booking.host?.name || "Professional Sitter"}
                </p>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "8px" }}>
                  {booking.status === "completed" ? (
                    <span style={{ color: "#10b981", fontSize: "12px", fontWeight: "bold", textTransform: "uppercase", display: "flex", alignItems: "center", gap: "4px" }}>
                      <FiCheckCircle /> Paid
                    </span>
                  ) : (
                    <span style={{ color: "#f59e0b", fontSize: "12px", fontWeight: "bold", textTransform: "uppercase", display: "flex", alignItems: "center", gap: "4px" }}>
                      <FiClock /> Awaiting Payment
                    </span>
                  )}
                </div>
              </div>

              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "24px", fontWeight: "bold", color: "#111827", marginBottom: "8px" }}>
                  ${booking.totalPrice}
                </div>
                {booking.status !== "completed" && (
                  <button
                    onClick={() => handleCheckout(booking._id)}
                    disabled={!stripeAvailable}
                    style={{
                      backgroundColor: stripeAvailable ? "#0f766e" : "#94a3b8",
                      color: "#fff",
                      border: "none",
                      padding: "10px 20px",
                      borderRadius: "8px",
                      fontWeight: "600",
                      cursor: stripeAvailable ? "pointer" : "not-allowed",
                    }}
                  >
                    {stripeAvailable ? "Pay Now" : "Unavailable"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}