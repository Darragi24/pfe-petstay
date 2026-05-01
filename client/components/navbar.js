import { useContext, useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import { FiBell, FiUser, FiMessageSquare } from "react-icons/fi";
import { AuthContext } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import { approveHost, rejectHost } from "../services/authService";
import NotificationItem from "./NotificationItem";

export default function Navbar({ notificationsCount: propCount = 0, onNotificationsClick }) {
  const { user, logoutUser } = useContext(AuthContext);
  const { socket } = useSocket() || {};
  const router = useRouter();

  // Notification States
  const [showDropdown, setShowDropdown] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [processingNotif, setProcessingNotif] = useState({});
  const [hasOpenedNotifications, setHasOpenedNotifications] = useState(false);
  const dropdownRef = useRef(null);

  // Logout confirmation state
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Message States
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  // --- DATA FETCHING ---

  const fetchNotifications = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      if (!token) return;

      const res = await fetch("http://localhost:5000/api/notifications", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("non-ok response");
      const data = await res.json();
      setNotifications(data);
    } catch (err) {
      console.error("Failed to fetch notifications", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchUnreadMessageCount = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      
      const res = await fetch("http://localhost:5000/api/messages/unread-count", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setUnreadMessagesCount(data.count || 0);
    } catch (err) {
      console.error("Failed to fetch unread message count", err);
    }
  };

  useEffect(() => {
    if (user) {
      fetchNotifications();
      fetchUnreadMessageCount();
    } else {
      setNotifications([]);
      setUnreadMessagesCount(0);
    }
  }, [user]);

  // --- SOCKET LISTENERS ---

  useEffect(() => {
    if (!socket) return;

    socket.on("new-notification", () => {
      setHasOpenedNotifications(false);
      fetchNotifications();
    });
    socket.on("host-status-updated", () => fetchNotifications());

    socket.on("new-message", (data) => {
      // Check if the user is currently looking at the chat that sent the message
      const isCurrentlyInThisChat = 
        router.pathname.includes("/messages") && 
        router.query.userId === (data.sender._id || data.sender);

      if (!isCurrentlyInThisChat) {
        setUnreadMessagesCount((prev) => prev + 1);
      }
    });

    return () => {
      socket.off("new-notification");
      socket.off("host-status-updated");
      socket.off("new-message");
    };
  }, [socket, router.pathname, router.query.userId]);

  // --- HANDLERS ---

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (router.pathname === "/notifications") {
      setHasOpenedNotifications(true);
    }
  }, [router.pathname]);

  const handleLogout = () => {
    setShowDropdown(false);
    setNotifications([]);
    setUnreadMessagesCount(0);
    setHasOpenedNotifications(false);
    logoutUser();
    router.push("/");
  };

  const handleLogoutClick = () => {
    setShowLogoutConfirm(true);
  };

  const confirmLogout = () => {
    setShowLogoutConfirm(false);
    handleLogout();
  };

  const cancelLogout = () => {
    setShowLogoutConfirm(false);
  };

  const handleBellClick = () => {
    const willOpen = !showDropdown;
    setShowDropdown(willOpen);
    if (willOpen) setHasOpenedNotifications(true);
    if (onNotificationsClick) onNotificationsClick();
  };

  // FIX: Redirects to /messages/[LOGGED_IN_USER_ID]
  const handleMessageIconClick = () => {
    const currentUserId = user?._id || user?.id;
    if (currentUserId) {
      router.push(`/messages/${currentUserId}`);
    } else {
      console.error("User ID not found in AuthContext");
      router.push("/"); // Fallback
    }
  };

  const getNotificationTarget = (notification) => {
    if (notification.type === "host_application_approved") return "/dashboard";
    if (notification.type === "host_application_rejected") return "/becomehost";
    if (notification.type === "host_application") return "/admin/hosts";
    return "/notifications";
  };

  const handleNotificationClick = async (notification) => {
    const target = getNotificationTarget(notification);
    setShowDropdown(false);
    router.push(target);
  };

  const approveNotification = async (notif) => {
    setProcessingNotif((p) => ({ ...p, [notif._id]: "approving" }));
    try {
      await approveHost(notif.data.applicantId);
      await fetch(`http://localhost:5000/api/notifications/mark-read/${notif._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      setNotifications((n) => n.filter((x) => x._id !== notif._id));
    } catch (err) { console.error(err); }
    finally { setProcessingNotif((p) => { const np = { ...p }; delete np[notif._id]; return np; }); }
  };

  const rejectNotification = async (notif) => {
    setProcessingNotif((p) => ({ ...p, [notif._id]: "rejecting" }));
    try {
      await rejectHost(notif.data.applicantId);
      await fetch(`http://localhost:5000/api/notifications/mark-read/${notif._id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      setNotifications((n) => n.filter((x) => x._id !== notif._id));
    } catch (err) { console.error(err); }
    finally { setProcessingNotif((p) => { const np = { ...p }; delete np[notif._id]; return np; }); }
  };

  // UI Helpers
  const unreadCount = notifications.filter((n) => !n.read).length;
  const visibleNotifications = notifications.filter((n) => !n.read);
  const isHost = user?.roles?.includes("host");
  const isOwner = user?.roles?.includes("owner");
  const isAdmin = user?.roles?.includes("admin");

  const becomeLabel = isHost ? "Update Host Profile" : "Become a Host";
  let navLinks = [{ label: "Profile", href: "/dashboard", icon: <FiUser size={18} /> }];

  if (isOwner) navLinks.push({ label: "My Pets", href: "/pets" }, { label: "Find a Host", href: "/find-host" }, { label: "My Bookings", href: "/bookings" }, { label: becomeLabel, href: "/becomehost" });
  if (isOwner || isHost) navLinks.push({ label: "Payments", href: "/payments" });
  navLinks.push({ label: "History", href: "/history" });
  if (isAdmin) navLinks.push({ label: "User Management", href: "/admin/users" }, { label: "Host Management", href: "/admin/hosts" });

  return (
    <>
      <nav style={{ position: "fixed", top: 0, left: 0, right: 0, width: "100%", padding: "14px 30px", display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#fff", boxShadow: "0 2px 12px rgba(15,118,110,0.16)", zIndex: 1000 }}>
        <div style={{ fontWeight: 700, color: "#0f766e", fontSize: 20 }}>
          PetStay 🐾
        </div>

      <div style={{ display: "flex", gap: 12 }}>
        {navLinks.map((link) => (
          <div
            key={link.href}
            onClick={() => router.push(link.href)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: link.icon ? 6 : 0,
              padding: "8px 22px",
              borderRadius: 30,
              backgroundColor: router.pathname === link.href ? "#0f766e" : "#f4f6f9",
              color: router.pathname === link.href ? "#fff" : "#0f766e",
              fontWeight: 600,
              cursor: "pointer",
              transition: "all 0.2s",
            }}
          >
            {link.icon} {link.label}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 20, position: "relative" }} ref={dropdownRef}>
        
        {/* MESSAGE ICON - NOW USES LOGGED IN USER ID */}
        <div 
          style={{ position: "relative", cursor: "pointer", display: "flex", alignItems: "center" }}
          onClick={handleMessageIconClick}
          title="Messages"
        >
          <FiMessageSquare size={24} color="#0f766e" />
          {unreadMessagesCount > 0 && (
            <span style={badgeStyle}>{unreadMessagesCount}</span>
          )}
        </div>

        <div
          style={{ position: "relative", cursor: "pointer", display: "flex", alignItems: "center" }}
          onClick={handleBellClick}
          title="View Notifications"
        >
          <FiBell size={24} color="#0f766e" />
          {unreadCount > 0 && !hasOpenedNotifications && (
            <span style={badgeStyle}>{unreadCount}</span>
          )}
        </div>

        {showDropdown && (
          <div style={{ position: "absolute", top: "45px", right: "80px", width: "320px", maxHeight: "400px", overflowY: "auto", backgroundColor: "#fff", borderRadius: "12px", boxShadow: "0 10px 25px rgba(15,118,110,0.16)", border: "1px solid #e2e8f0", zIndex: 200 }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid #e2e8f0", fontWeight: 600 }}>Notifications</div>
            <div>
              {loading ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#64748b" }}>Loading...</div>
              ) : visibleNotifications.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#64748b" }}>No new notifications</div>
              ) : (
                visibleNotifications.map((notif) => (
                  <NotificationItem key={notif._id} note={notif} isAdmin={isAdmin} busyId={processingNotif[notif._id] ? notif._id : null} onClick={handleNotificationClick} onApprove={approveNotification} onReject={rejectNotification} />
                ))
              )}
            </div>
            <div style={{ padding: "10px 16px", borderTop: "1px solid #e2e8f0", textAlign: "center", fontSize: "0.9rem", color: "#0f766e", cursor: "pointer" }} onClick={() => { setShowDropdown(false); router.push({ pathname: "/notifications", query: { filter: "all" } }); }}>View All</div>
          </div>
        )}

        <button type="button" onClick={handleLogoutClick} style={{ padding: "6px 18px", backgroundColor: "#0f766e", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 500 }}>
          Logout
        </button>
      </div>

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3000,
          }}
          onClick={cancelLogout}
        >
          <div
            style={{
              backgroundColor: "#fff",
              borderRadius: 12,
              padding: 24,
              maxWidth: 400,
              width: "90%",
              textAlign: "center",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ marginTop: 0, marginBottom: 16 }}>Confirm Logout</h3>
            <p style={{ marginBottom: 24, color: "#64748b" }}>
              Are you sure you want to log out? You will need to sign in again to access your account.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
              <button
                onClick={cancelLogout}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "#f1f5f9",
                  color: "#64748b",
                  border: "1px solid #e2e8f0",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontWeight: 500,
                }}
              >
                Cancel
              </button>
              <button
                onClick={confirmLogout}
                style={{
                  padding: "8px 16px",
                  backgroundColor: "#dc2626",
                  color: "#fff",
                  border: "none",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontWeight: 500,
                }}
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}

    </nav>
    <div style={{ height: 72, width: "100%" }} />
  </>
  );
}

const badgeStyle = {
  position: "absolute",
  top: -6,
  right: -6,
  backgroundColor: "#dc2626",
  color: "#fff",
  borderRadius: "50%",
  padding: "2px 6px",
  fontSize: 11,
  fontWeight: 700,
  border: "2px solid #fff",
  minWidth: "18px",
  textAlign: "center"
};