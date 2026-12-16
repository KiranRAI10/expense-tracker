
import React, { useEffect, useState } from "react";

const ActivityTimeline = () => {
  const [activities, setActivities] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    const fetchActivities = async () => {
      try {
        setLoading(true);
        setError("");

        const params = new URLSearchParams();

        if (search.trim()) {
          params.append("search", search.trim());
        }

        const response = await fetch(
          `/api/audit?${params.toString()}`,
          {
            method: "GET",
            credentials: "include",
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          throw new Error("Unable to load activity history");
        }

        const result = await response.json();

        setActivities(result.data || []);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message || "Something went wrong");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchActivities();

    return () => controller.abort();
  }, [search]);

  return (
    <div style={styles.container}>
      <h2>Activity Timeline</h2>

      <p style={styles.subtitle}>
        View your account activity and important changes.
      </p>

      <input
        type="text"
        placeholder="Search activity..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={styles.search}
      />

      {loading && <p>Loading activities...</p>}

      {error && <p style={styles.error}>{error}</p>}

      {!loading && !error && activities.length === 0 && (
        <p>No activity records found.</p>
      )}

      {!loading &&
        activities.map((activity) => (
          <div key={activity._id} style={styles.card}>
            <h3>{activity.action}</h3>

            <p>{activity.description}</p>

            <small>
              {activity.entityType} ·{" "}
              {new Date(activity.createdAt).toLocaleString()}
            </small>
          </div>
        ))}
    </div>
  );
};

const styles = {
  container: {
    maxWidth: "900px",
    margin: "30px auto",
    padding: "20px",
    fontFamily: "Arial, sans-serif",
  },
  subtitle: {
    color: "#666",
    marginBottom: "20px",
  },
  search: {
    width: "100%",
    padding: "12px",
    marginBottom: "20px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    boxSizing: "border-box",
  },
  card: {
    padding: "16px",
    marginBottom: "12px",
    border: "1px solid #ddd",
    borderRadius: "8px",
    backgroundColor: "#fff",
  },
  error: {
    color: "red",
  },
};

export default ActivityTimeline;
