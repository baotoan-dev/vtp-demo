export function ok(res, data = null, message = "OK") {
  return res.status(200).json({
    status: 200,
    error: false,
    message,
    data,
  });
}

export function fail(res, message = "System error", status = 200, data = null) {
  return res.status(200).json({
    status,
    error: true,
    message,
    data,
  });
}
