// Small helper so household code can throw an HTTP error (with optional JSON
// details such as the current document on a version conflict) from anywhere.
class HttpError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Same idea as middleware/asyncHandler, but also understands HttpError.
const householdHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ message: err.message, ...err.details });
    }
    return next(err);
  });

module.exports = { HttpError, householdHandler };
