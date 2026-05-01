import { useState, useEffect, useContext } from "react";
import Navbar from "../components/navbar";
import { useRouter } from "next/router";
import { AuthContext } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";

export default function Bookings() {
  const router = useRouter();
  const { user, loading: authLoading } = useContext(AuthContext);
  const { socket } = useSocket() || {};

  const [activeTab, setActiveTab] = useState("sent"); // 'sent' or 'received'
  const [sentBookings, setSentBookings] = useState([]);
  const [receivedBookings, setReceivedBookings] = useState([]);
  const [busyBookingId, setBusyBookingId] = useState(null);
  const [error, setError] = useState("");

  // Redirect if not logged in (wait for auth to finish loading)
  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
    }
  }, [user, authLoading, router]);

  // Fetch bookings on mount
  useEffect(() => {
    if (user) {
      fetchMyBookings();
      fetchHostBookings();
    }
  }, [user]);

  // Listen for real-time updates via Socket.IO
  useEffect(() => {
    if (!socket) return;

    socket.on("booking-updated", (data) => {
      // Refresh bookings when status changes
      fetchMyBookings();
      fetchHostBookings();
    });

    return () => socket.off("booking-updated");
  }, [socket]);

  const fetchMyBookings = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch("http://localhost:5000/api/bookings/my-bookings", {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) throw new Error("Failed to fetch bookings");
      const data = await response.json();
      setSentBookings(data);
    } catch (err) {
      console.error(err);
      setError("Failed to load your bookings");
    }
  };

  const fetchHostBookings = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch("http://localhost:5000/api/bookings/host-bookings", {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) throw new Error("Failed to fetch host bookings");
      const data = await response.json();
      setReceivedBookings(data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleHostAccept = async (bookingId) => {
    setBusyBookingId(bookingId);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`http://localhost:5000/api/bookings/${bookingId}/accept`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to accept booking request.");
      await fetchHostBookings();
      await fetchMyBookings();
    } catch (err) {
      console.error(err);
      setError(err.message || "Unable to accept booking request.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleHostReject = async (bookingId) => {
    setBusyBookingId(bookingId);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`http://localhost:5000/api/bookings/${bookingId}/reject`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to reject booking request.");
      await fetchHostBookings();
      await fetchMyBookings();
    } catch (err) {
      console.error(err);
      setError(err.message || "Unable to reject booking request.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setBusyBookingId(bookingId);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`http://localhost:5000/api/bookings/${bookingId}/cancel`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.message || "Failed to cancel booking request.");
      }
      await fetchMyBookings();
      await fetchHostBookings();
    } catch (err) {
      console.error(err);
      setError(err.message || "Unable to cancel booking request.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const getStatusLabel = (status, isSent) => {
    switch (status) {
      case "completed":
        return isSent ? "Paid" : "Approved & Paid";
      case "accepted":
        return isSent ? "Awaiting Payment" : "Approved & Awaiting for Payment";
      case "rejected":
        return "Rejected";
      case "cancelled":
        return "Cancelled";
      default:
        return "Pending";
    }
  };

  const getStatusBadge = (status, isSent) => {
    const statusStyles = {
      pending: { bg: "#fef3c7", text: "#92400e" },
      accepted: { bg: "#dcfce7", text: "#166534" },
      rejected: { bg: "#fee2e2", text: "#991b1b" },
      completed: { bg: "#d1fae5", text: "#065f46" },
      cancelled: { bg: "#f3f4f6", text: "#6b7280" },
    };

    const style = statusStyles[status] || statusStyles.pending;
    return (
      <span
        style={{
          display: "inline-block",
          backgroundColor: style.bg,
          color: style.text,
          padding: "4px 12px",
          borderRadius: 20,
          fontSize: "0.85rem",
          fontWeight: 600,
        }}
      >
        {getStatusLabel(status, isSent)}
      </span>
    );
  };

  const BookingCard = ({ booking, isSent, onAccept, onReject, onCancel, showActions }) => {
    const nameLabel = isSent ? booking.host?.name || "Host" : booking.requester?.name || "Requester";
    const petLabel = booking.pet?.name || booking.pet?.breed || "Unknown Pet";
    const petTypeLabel = booking.pet?.petType || booking.pet?.type || booking.pet?.breed || "pet";

    return (
      <div
        style={{
          backgroundColor: "#fff",
          borderRadius: 12,
          padding: 20,
          boxShadow: "0 2px 8px rgba(15,118,110,0.14)",
          marginBottom: 16,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
          <div style={{ flex: 1 }}>
            <h3 style={{ margin: "0 0 8px 0", color: "#1e293b" }}>
              {nameLabel}
            </h3>
            <p style={{ margin: "4px 0", color: "#64748b", fontSize: "0.9rem" }}>
              📅 {new Date(booking.startDate).toLocaleDateString()} to{" "}
              {new Date(booking.endDate).toLocaleDateString()}
            </p>
            <p style={{ margin: "4px 0", color: "#64748b", fontSize: "0.9rem" }}>
              🐾 Pet: {petLabel} ({petTypeLabel})
            </p>
            <p style={{ margin: "8px 0 0 0", color: "#1e293b", fontWeight: 600 }}>
              💰 ${booking.totalPrice} total
            </p>
          </div>

        <div style={{ textAlign: "right" }}>
          {getStatusBadge(booking.status, isSent)}

          {booking.status === "pending" && isSent && (
            <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                disabled={busyBookingId === booking._id}
                onClick={() => onCancel && onCancel(booking._id)}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "#ef4444",
                  color: "#fff",
                  border: "none",
                  borderRadius: 6,
                  cursor: busyBookingId === booking._id ? "not-allowed" : "pointer",
                  fontWeight: 600,
                }}
              >
                {busyBookingId === booking._id ? "…" : "Cancel"}
              </button>
            </div>
          )}

          {booking.status === "pending" && !isSent && showActions && (
            <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                disabled={busyBookingId === booking._id}
                onClick={() => onAccept && onAccept(booking._id)}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "#10b981",
                  color: "#fff",
                  border: "none",
                  borderRadius: 6,
                  cursor: busyBookingId === booking._id ? "not-allowed" : "pointer",
                  fontWeight: 600,
                }}
              >
                {busyBookingId === booking._id ? "…" : "Accept"}
              </button>
              <button
                disabled={busyBookingId === booking._id}
                onClick={() => onReject && onReject(booking._id)}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "#ef4444",
                  color: "#fff",
                  border: "none",
                  borderRadius: 6,
                  cursor: busyBookingId === booking._id ? "not-allowed" : "pointer",
                  fontWeight: 600,
                }}
              >
                {busyBookingId === booking._id ? "…" : "Reject"}
              </button>
            </div>
          )}

          {['accepted', 'completed'].includes(booking.status) && (
            <button
              onClick={() => router.push(`/messages/${isSent ? booking.host._id : booking.requester._id}`)}
              style={{
                marginTop: 12,
                padding: "8px 16px",
                backgroundColor: "#0f766e",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                cursor: "pointer",
                fontWeight: 600,
                fontSize: "0.9rem",
              }}
            >
              Message
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

  const pendingSent = sentBookings.filter((b) => b.status === "pending");
  const approvedSent = sentBookings.filter((b) => ["accepted", "completed"].includes(b.status));
  const approvedReceived = receivedBookings.filter((b) => ["accepted", "completed"].includes(b.status));
  const pendingReceived = receivedBookings.filter((b) => b.status === "pending");

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#f8fafc" }}>
      <Navbar />

      <div style={{ maxWidth: "800px", margin: "0 auto", padding: "40px 20px" }}>
        <h1 style={{ color: "#1e293b", marginBottom: 8 }}>My Bookings</h1>
        <p style={{ color: "#6b7280", marginBottom: 24, fontSize: "0.9rem" }}>
          Pending booking requests you sent appear here and can be cancelled while pending. Approved stays are shown below.
        </p>

        {error && (
          <div
            style={{
              backgroundColor: "#fee2e2",
              color: "#991b1b",
              padding: 16,
              borderRadius: 8,
              marginBottom: 20,
            }}
          >
            ❌ {error}
          </div>
        )}

        {/* Tabs */}
        <div
          style={{
            display: "flex",
            gap: 0,
            marginBottom: 24,
            borderBottom: "2px solid #e2e8f0",
          }}
        >
          <button
            onClick={() => setActiveTab("sent")}
            style={{
              padding: "12px 24px",
              backgroundColor: activeTab === "sent" ? "#fff" : "transparent",
              borderBottom: activeTab === "sent" ? "3px solid #0f766e" : "none",
              color: activeTab === "sent" ? "#0f766e" : "#64748b",
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "1rem",
              transition: "all 0.3s",
            }}
          >
            My Booking Requests ({pendingSent.length + approvedSent.length})
          </button>
          <button
            onClick={() => setActiveTab("received")}
            style={{
              padding: "12px 24px",
              backgroundColor: activeTab === "received" ? "#fff" : "transparent",
              borderBottom: activeTab === "received" ? "3px solid #0f766e" : "none",
              color: activeTab === "received" ? "#0f766e" : "#64748b",
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "1rem",
              transition: "all 0.3s",
            }}
          >
            Hosting Requests ({pendingReceived.length + approvedReceived.length})
          </button>
        </div>

        {/* Content: show approved or paid stays here. Past history is still available on the History page. */}
        {activeTab === "sent" ? (
          <div>
            {pendingSent.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, color: "#1e293b" }}>Pending Requests</h3>
                {pendingSent.map((booking) => (
                  <BookingCard
                    key={booking._id}
                    booking={booking}
                    isSent={true}
                    onCancel={handleCancelBooking}
                  />
                ))}
              </div>
            )}
            {approvedSent.length === 0 && pendingSent.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px 20px", color: "#64748b" }}>
                No booking requests yet. <a href="/find-host">Find a host</a>
              </div>
            ) : (
              approvedSent.map((booking) => (
                <BookingCard key={booking._id} booking={booking} isSent={true} />
              ))
            )}
          </div>
        ) : (
          <div>
            {pendingReceived.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, color: "#1e293b" }}>Pending Booking Requests</h3>
                {pendingReceived.map((booking) => (
                  <BookingCard
                    key={booking._id}
                    booking={booking}
                    isSent={false}
                    showActions={true}
                    onAccept={handleHostAccept}
                    onReject={handleHostReject}
                  />
                ))}
              </div>
            )}
            {approvedReceived.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px 20px", color: "#64748b" }}>
                No approved or paid stays yet.
              </div>
            ) : (
              approvedReceived.map((booking) => (
                <BookingCard key={booking._id} booking={booking} isSent={false} />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
