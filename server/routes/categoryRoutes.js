const express = require("express");
const router = express.Router();
const {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  restoreDefaultCategories,
} = require("../controllers/categoryController");
const { protect } = require("../middleware/auth");

router.use(protect);

router.route("/").get(getCategories).post(createCategory);
router.post("/restore-defaults", restoreDefaultCategories);
router.route("/:id").put(updateCategory).delete(deleteCategory);

module.exports = router;
