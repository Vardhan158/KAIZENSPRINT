const mongoose = require("mongoose");

const validateObjectId = (paramNames = ["id"]) => {
  return (req, res, next) => {
    for (const param of paramNames) {
      const idVal = req.params[param] || req.body[param] || req.query[param];
      if (idVal && !mongoose.Types.ObjectId.isValid(idVal)) {
        return res
          .status(400)
          .json({ error: `Invalid identifier format for parameter: ${param}` });
      }
    }
    next();
  };
};

module.exports = validateObjectId;
